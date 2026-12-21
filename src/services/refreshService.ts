import {
  Channel,
  ChannelRefreshResult,
  LibraryRefreshSummary,
} from "../types/models";
import { buildChannelFeedUrl, isPlaylist } from "../security/urlValidator";
import { HttpClient, HttpNetworkError } from "../network/httpClient";
import { HostRateLimiter } from "../network/rateLimiter";
import { AtomParseError, parseYouTubeAtomFeed } from "../network/atomFeedParser";
import { OpenTubeStore } from "../storage/store";

export function refreshDue(channel: Channel, defaultMinutes: number, now: number): boolean {
  if (channel.paused) return false;
  const last = Date.parse(channel.lastRefreshedAt ?? channel.addedAt);
  return !Number.isFinite(last) || now - last >= (channel.intervalMinutes ?? defaultMinutes) * 60000;
}

export type RefreshStateListener = (state: RefreshRuntimeState) => void;

export interface RefreshRuntimeState {
  isGlobalRefreshing: boolean;
  activeChannelIds: Set<string>;
  lastSummary?: LibraryRefreshSummary;
  progress?: { completed: number; total: number };
}

/**
 * Coordinates single-channel and full-library Atom feed refreshes with:
 * - Bounded concurrency and per-host rate limiting
 * - Graceful failure handling and cached feed retention
 * - Duplicate video ID prevention
 * - Immutable local viewing status
 * - Deduplicated in-flight refresh guards
 */
export class RefreshService {
  private readonly activeChannelPromises = new Map<string, Promise<ChannelRefreshResult>>();
  private isGlobalRefreshing = false;
  private batch?: Promise<LibraryRefreshSummary>;
  private progress?: RefreshRuntimeState["progress"];
  private lastSummary?: LibraryRefreshSummary;
  private readonly listeners = new Set<RefreshStateListener>();

  constructor(
    private readonly store: OpenTubeStore,
    private readonly httpClient: HttpClient,
    private readonly rateLimiter: HostRateLimiter,
  ) {}

  getRuntimeState(): RefreshRuntimeState {
    return {
      isGlobalRefreshing: this.isGlobalRefreshing,
      activeChannelIds: new Set(this.activeChannelPromises.keys()),
      lastSummary: this.lastSummary,
      progress: this.progress && { ...this.progress },
    };
  }

  subscribe(listener: RefreshStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const state = this.getRuntimeState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (error) {
        console.error("[OpenTube] Refresh listener error:", error);
      }
    }
  }

  syncRateLimiterFromSettings(): void {
    const settings = this.store.getSettings();
    this.rateLimiter.updateConfig({
      maxConcurrentRequests: settings.maxConcurrentRequests,
      minHostRequestIntervalMs: settings.minHostRequestIntervalMs,
    });
    this.httpClient.setMaxUnderlyingInFlight?.(settings.maxConcurrentRequests);
  }

  async refreshChannel(channelId: string): Promise<ChannelRefreshResult> {
    const existingPromise = this.activeChannelPromises.get(channelId);
    if (existingPromise) {
      return existingPromise;
    }

    const channel = this.store.getChannel(channelId);
    if (!channel) {
      const now = new Date().toISOString();
      return {
        channelId,
        channelTitle: channelId,
        ok: false,
        newVideosCount: 0,
        updatedVideosCount: 0,
        preservedOfflineCount: 0,
        duplicateEntriesSkipped: 0,
        error: "Channel not found.",
        fetchedAt: now,
      };
    }

    this.syncRateLimiterFromSettings();

    const promise = this.refreshWithHistory(channel).finally(() => {
      this.activeChannelPromises.delete(channelId);
      this.notify();
    });

    this.activeChannelPromises.set(channelId, promise);
    this.notify();
    return promise;
  }

  private async refreshWithHistory(channel: Channel): Promise<ChannelRefreshResult> {
    const source = channel.feedUrl;
    const result = await this.executeChannelRefresh(channel);
    // Keep the primary feed's cache, errors and new-upload notifications independent.
    if (!result.ok || isPlaylist(channel.id) || !this.store.getSettings().dualFeed || channel.excludeShorts ||
        this.store.getChannel(channel.id)?.feedUrl !== source) return result;
    try {
      const history = await this.checkOtherFeed(channel.id);
      return { ...result, historyAdded: history.added };
    } catch {
      return { ...result, historyUnavailable: true };
    }
  }

  async checkOtherFeed(id: string): Promise<{added:number; found:number}> {
    const channel = this.store.getChannel(id);
    if (!channel) throw Error("Channel missing");
    if (isPlaylist(id)) throw Error("Playlists have a single feed");
    const url = buildChannelFeedUrl(id, !channel.excludeShorts);
    this.syncRateLimiterFromSettings();
    const response = await this.rateLimiter.schedule(url, () =>
      this.httpClient.get(url, {timeoutMs:this.store.getSettings().requestTimeoutMs}));
    if (response.status !== 200) throw Error("Alternate feed unavailable (HTTP " + response.status + ").");
    const parsed = parseYouTubeAtomFeed(response.text, {fallbackChannelId:id, fallbackChannelTitle:channel.title,
      includeThumbnails:false});
    if (parsed.feed.channelId !== id) throw Error("Feed channel mismatch");
    const entries = parsed.feed.entries.filter(e => e.channelId === id);
    return {added:await this.store.addHistory(id, entries), found:entries.length};
  }

  refreshAll(options: { includePaused?: boolean; failedOnly?: boolean; dueAt?: number } = {}): Promise<LibraryRefreshSummary> {
    if (this.batch) return this.batch;
    const channels = this.store.listChannels().filter(ch =>
      (options.dueAt === undefined || refreshDue(ch, this.store.getSettings().refreshIntervalMinutes, options.dueAt)) &&
      (!ch.paused || options.includePaused) && (!options.failedOnly || ch.lastError))
      .map(ch => ({ ...ch }));
    this.isGlobalRefreshing = true;
    this.progress = { completed: 0, total: channels.length };
    this.batch = Promise.resolve().then(() => this.runBatch(channels, !!options.failedOnly, options.dueAt !== undefined));
    this.notify();
    return this.batch;
  }

  private async runBatch(channels: Channel[], failedOnly: boolean, scheduled: boolean): Promise<LibraryRefreshSummary> {
    const startedAt = new Date().toISOString();
    try {
      this.syncRateLimiterFromSettings();
      const results: ChannelRefreshResult[] = [];
      let next = 0;
      const worker = async () => {
        while (next < channels.length) {
          const channel = channels[next++];
          const current = this.store.getChannel(channel.id);
          if (!current || (!channel.paused && current.paused) || (failedOnly && !current.lastError)) {
            if (this.progress) this.progress.total--;
            continue;
          }
          const result = await this.refreshChannel(channel.id);
          results.push(result);
          if (this.progress) this.progress.completed++;
          this.notify();
        }
      };
      const count = Math.min(channels.length, this.store.getSettings().maxConcurrentRequests);
      await Promise.all(Array.from({ length: count }, worker));

      const completedAt = new Date().toISOString();
      let succeeded = 0;
      let failed = 0;
      let newVideosTotal = 0;

      for (const r of results) {
        if (r.ok) succeeded += 1;
        else failed += 1;
        newVideosTotal += r.newVideosCount;
      }

      const summary: LibraryRefreshSummary = {
        startedAt,
        completedAt,
        totalChannels: results.length,
        succeeded,
        failed,
        newVideosTotal,
        results,
      };

      this.lastSummary = summary;
      if (!failedOnly && !scheduled && results.length) await this.store.recordGlobalRefreshCompleted(completedAt);
      return summary;
    } finally {
      this.batch = undefined;
      this.progress = undefined;
      this.isGlobalRefreshing = false;
      this.notify();
    }
  }

  private async executeChannelRefresh(channel: Channel): Promise<ChannelRefreshResult> {
    const attemptedAt = new Date().toISOString();
    const settings = this.store.getSettings();

    const headers: Record<string, string> = {};
    if (channel.cachedFeed?.etag) {
      headers["If-None-Match"] = channel.cachedFeed.etag;
    }
    if (channel.cachedFeed?.lastModified) {
      headers["If-Modified-Since"] = channel.cachedFeed.lastModified;
    }

    try {
      const response = await this.rateLimiter.schedule(channel.feedUrl, () =>
        this.httpClient.get(channel.feedUrl, {
          headers,
          timeoutMs: settings.requestTimeoutMs,
        }),
      );

      if (response.status === 304) {
        await this.store.recordChannelNotModified(channel.id, attemptedAt);
        return {
          channelId: channel.id,
          channelTitle: channel.title,
          ok: true,
          newVideosCount: 0,
          updatedVideosCount: 0,
          preservedOfflineCount: 0,
          duplicateEntriesSkipped: 0,
          fetchedAt: attemptedAt,
          fromCacheFallback: true,
        };
      }

      if (response.status >= 400) {
        const message = `HTTP ${response.status} while fetching channel feed.`;
        await this.store.recordChannelRefreshFailure(channel.id, message, attemptedAt);
        return {
          channelId: channel.id,
          channelTitle: channel.title,
          ok: false,
          newVideosCount: 0,
          updatedVideosCount: 0,
          preservedOfflineCount: 0,
          duplicateEntriesSkipped: 0,
          error: message,
          fetchedAt: attemptedAt,
          fromCacheFallback: Boolean(channel.cachedFeed),
        };
      }

      const parsed = parseYouTubeAtomFeed(response.text, {
        fallbackChannelId: channel.id,
        fallbackChannelTitle: channel.title,
        includeThumbnails: settings.loadRemoteThumbnails,
      });

      if (parsed.feed.channelId !== channel.id) throw Error("Feed channel mismatch");
      const mergeSummary = await this.store.mergeFeedEntries(
        channel.id,
        parsed.feed.entries,
        attemptedAt,
        {
          feedTitle: channel.excludeShorts ? undefined : parsed.feed.channelTitle,
          etag: response.headers["etag"],
          lastModified: response.headers["last-modified"],
          duplicateEntriesSkipped: parsed.duplicateEntriesSkipped,
        },
      );

      return {
        channelId: channel.id,
        channelTitle: this.store.getChannel(channel.id)?.title ?? channel.title,
        ok: true,
        newVideosCount: mergeSummary.newVideosCount,
        updatedVideosCount: mergeSummary.updatedVideosCount,
        preservedOfflineCount: mergeSummary.preservedOfflineCount,
        duplicateEntriesSkipped: mergeSummary.duplicateEntriesSkipped,
        fetchedAt: attemptedAt,
      };
    } catch (error) {
      let errorMessage: string;
      if (error instanceof AtomParseError || error instanceof HttpNetworkError) {
        errorMessage = error.message;
      } else if (error instanceof Error) {
        errorMessage = error.message;
      } else {
        errorMessage = String(error);
      }

      await this.store.recordChannelRefreshFailure(
        channel.id,
        errorMessage,
        attemptedAt,
      );

      return {
        channelId: channel.id,
        channelTitle: channel.title,
        ok: false,
        newVideosCount: 0,
        updatedVideosCount: 0,
        preservedOfflineCount: 0,
        duplicateEntriesSkipped: 0,
        error: errorMessage,
        fetchedAt: attemptedAt,
        fromCacheFallback: Boolean(channel.cachedFeed),
      };
    }
  }
}
