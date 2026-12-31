import { TranscriptError } from "./transcriptError";

const KEY = "opentube:caption-pause:v1";
const HOUR = 3600000;
// Local policy only. YouTube may continue to limit requests after this time.
const PAUSE = 4 * HOUR;

export interface CaptionTiming {
  storage?: {
    loadLocalStorage(key: string): unknown;
    saveLocalStorage(key: string, value: number): void;
  };
  now?: () => number;
  spacingMs?: number;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function cancel() {
      window.clearTimeout(timer);
      reject(new TranscriptError("trCancelled"));
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

// One lane per vault for manual, player and course requests. Never schedule a retry.
export class CaptionPacing {
  private tail = Promise.resolve();
  private next = 0;
  private until = 0;
  private readonly now: () => number;
  private readonly missing = new Map<string, number>();

  constructor(private readonly timing: CaptionTiming = {}) {
    this.now = timing.now ?? Date.now;
    try {
      const value = timing.storage?.loadLocalStorage(KEY);
      const now = this.now();
      if (typeof value === "number" && Number.isSafeInteger(value) &&
          value > now && value <= now + PAUSE) this.until = value;
    } catch { /* The session can still enforce its own pause. */ }
  }

  get paused() { return this.until > this.now(); }

  async beforeFallback(signal: AbortSignal) {
    await wait(Math.min(4000, this.timing.spacingMs ?? 4000), signal);
  }

  async run<T>(key: string, background: boolean, signal: AbortSignal,
               task: () => Promise<T>): Promise<T> {
    const operation = this.tail.then(async () => {
      if (signal.aborted) throw new TranscriptError("trCancelled");
      if (this.paused) throw new TranscriptError("trRateLimit", this.until);
      if (background && (this.missing.get(key) ?? 0) > this.now())
        throw new TranscriptError("trNoCaptions");
      const delay = this.next - this.now();
      if (delay > 0) await wait(Math.min(delay, this.timing.spacingMs ?? 10000), signal);
      if (signal.aborted) throw new TranscriptError("trCancelled");
      try {
        const result = await task();
        this.missing.delete(key);
        return result;
      } catch (err) {
        if (err instanceof TranscriptError && err.code === "trRateLimit") {
          this.until = this.now() + PAUSE;
          try { this.timing.storage?.saveLocalStorage(KEY, this.until); }
          catch { /* Retain the deadline in memory if local storage is unavailable. */ }
          throw new TranscriptError("trRateLimit", this.until);
        }
        if (err instanceof TranscriptError && err.code === "trNoCaptions") {
          this.missing.delete(key);
          if (this.missing.size >= 1000) this.missing.delete(this.missing.keys().next().value!);
          this.missing.set(key, this.now() + HOUR);
        }
        throw err;
      } finally {
        this.next = this.now() + (this.timing.spacingMs ?? 10000);
      }
    });
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
