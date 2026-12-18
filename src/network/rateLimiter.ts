import {
  MAX_CONCURRENT_REQUESTS,
  MAX_HOST_INTERVAL_MS,
  MIN_CONCURRENT_REQUESTS,
  MIN_HOST_INTERVAL_MS,
  RateLimitConfig,
} from "../types/models";

export interface RateLimiterOptions extends RateLimitConfig {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface QueuedTask<T> {
  host: string;
  fn: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export interface RateLimiterMetrics {
  activeCount: number;
  queuedCount: number;
  peakConcurrency: number;
  totalDispatched: number;
  hostDispatches: Record<string, number>;
  config: RateLimitConfig;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function clampRateLimitConfig(config: RateLimitConfig): RateLimitConfig {
  const maxConcurrentRequests = Math.max(
    MIN_CONCURRENT_REQUESTS,
    Math.min(MAX_CONCURRENT_REQUESTS, Math.floor(config.maxConcurrentRequests)),
  );
  const minHostRequestIntervalMs = Math.max(
    MIN_HOST_INTERVAL_MS,
    Math.min(MAX_HOST_INTERVAL_MS, Math.floor(config.minHostRequestIntervalMs)),
  );
  return { maxConcurrentRequests, minHostRequestIntervalMs };
}

/**
 * Enforces both bounded global concurrency (1..6) and per-host minimum spacing
 * (>= 100ms) between request dispatches so large subscription libraries never
 * hammer YouTube.
 */
export class HostRateLimiter {
  private config: RateLimitConfig;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  private activeCount = 0;
  private peakConcurrency = 0;
  private totalDispatched = 0;
  private readonly hostLastDispatch = new Map<string, number>();
  private readonly hostDispatches = new Map<string, number>();
  private readonly hostChains = new Map<string, Promise<void>>();
  private readonly queue: QueuedTask<unknown>[] = [];

  constructor(options: RateLimiterOptions) {
    this.config = clampRateLimitConfig(options);
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  updateConfig(config: RateLimitConfig): void {
    this.config = clampRateLimitConfig(config);
    this.dispatchQueuedTasks();
  }

  getConfig(): RateLimitConfig {
    return { ...this.config };
  }

  getMetrics(): RateLimiterMetrics {
    const dispatches: Record<string, number> = {};
    for (const [host, count] of this.hostDispatches.entries()) {
      dispatches[host] = count;
    }
    return {
      activeCount: this.activeCount,
      queuedCount: this.queue.length,
      peakConcurrency: this.peakConcurrency,
      totalDispatched: this.totalDispatched,
      hostDispatches: dispatches,
      config: { ...this.config },
    };
  }

  schedule<T>(urlOrHost: string, fn: () => Promise<T>): Promise<T> {
    const host = this.extractHost(urlOrHost);
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        host,
        fn: fn as () => Promise<unknown>,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.dispatchQueuedTasks();
    });
  }

  private extractHost(urlOrHost: string): string {
    try {
      return new URL(urlOrHost).hostname.toLowerCase();
    } catch {
      return urlOrHost.toLowerCase();
    }
  }

  private dispatchQueuedTasks(): void {
    while (
      this.activeCount < this.config.maxConcurrentRequests &&
      this.queue.length > 0
    ) {
      const task = this.queue.shift();
      if (!task) break;
      this.activeCount += 1;
      if (this.activeCount > this.peakConcurrency) {
        this.peakConcurrency = this.activeCount;
      }
      void this.executeTask(task);
    }
  }

  private async reserveHostSlot(host: string): Promise<void> {
    const previous = this.hostChains.get(host) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    this.hostChains.set(host, previous.then(() => current));

    await previous;
    try {
      const last = this.hostLastDispatch.get(host);
      if (last !== undefined) {
        const elapsed = this.now() - last;
        const waitMs = this.config.minHostRequestIntervalMs - elapsed;
        if (waitMs > 0) {
          await this.sleep(waitMs);
        }
      }
      this.recordDispatch(host);
    } finally {
      releaseCurrent();
    }
  }

  private recordDispatch(host: string): void {
    this.hostLastDispatch.set(host, this.now());
    this.totalDispatched += 1;
    this.hostDispatches.set(host, (this.hostDispatches.get(host) ?? 0) + 1);
  }

  private async executeTask(task: QueuedTask<unknown>): Promise<void> {
    try {
      await this.reserveHostSlot(task.host);
      const result = await task.fn();
      task.resolve(result);
    } catch (error) {
      task.reject(error);
    } finally {
      this.activeCount -= 1;
      this.dispatchQueuedTasks();
    }
  }
}
