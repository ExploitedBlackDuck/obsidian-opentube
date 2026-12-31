export const DATA_SCHEMA_VERSION = 1;

export const MIN_CONCURRENT_REQUESTS = 1;
export const MAX_CONCURRENT_REQUESTS = 6;
export const MIN_HOST_INTERVAL_MS = 100;
export const MAX_HOST_INTERVAL_MS = 10000;

/** Semantic domain type aliases for clarity and stronger self-documentation */
export type ChannelId = string; // Canonical 24-char YouTube ID starting with "UC"
export type VideoId = string; // Canonical 11-char YouTube video ID
export type IsoTimestamp = string; // ISO 8601 UTC timestamp
export type CanonicalUrl = string; // Strictly validated HTTPS YouTube URL

export interface RateLimitConfig {
  maxConcurrentRequests: number; // Bounded concurrency (1..6)
  minHostRequestIntervalMs: number; // Per-host minimum spacing (100..10000 ms)
}

export type WatchStatus = "new" | "unwatched" | "watching" | "watched";

export type VideoFilterOverride = "keep" | "hide";

export type StatusFilter =
  | "all"
  | "unwatched_queue"
  | "watch_later"
  | "hidden"
  | WatchStatus;

export type ViewMode = "grid" | "list";

export type SortOrder = "newest" | "oldest" | "channel" | "title";

export type DateRangeFilter = "all" | "today" | "7d" | "30d" | "90d" | "year";

export type SidebarSection = "all" | "unwatched" | "watch_later" | "watched";

export type OpenMarksMode = "auto" | "plugin-api" | "markdown-folder";

export interface Collection {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  collapsed?: boolean;
  createdAt: IsoTimestamp;
}

export interface ChannelRefreshCache {
  fetchedAt: IsoTimestamp;
  feedTitle?: string;
  entryCount: number;
  videoIds: VideoId[];
  etag?: string;
  lastModified?: string;
}

export interface Channel {
  id: ChannelId;
  title: string;
  handle?: string;
  url: CanonicalUrl;
  feedUrl: CanonicalUrl;
  excludeShorts: boolean;
  collectionId: string | null;
  collectionIds?: string[];
  includeTerms?: string[];
  excludeTerms?: string[];
  addedAt: IsoTimestamp;
  lastRefreshedAt?: IsoTimestamp;
  lastSuccessfulRefreshAt?: IsoTimestamp;
  lastError?: string;
  consecutiveFailures: number;
  cachedFeed?: ChannelRefreshCache;
  intervalMinutes?: number;
  paused?: boolean;
  favorite?: boolean;
}

export function getChannelCollectionIds(
  channel: Pick<Channel, "collectionId" | "collectionIds"> | undefined | null,
  collections?: Record<string, Collection>,
): string[] {
  if (!channel) return [];
  let candidates: unknown[];
  if (Array.isArray(channel.collectionIds)) {
    const syncedPrimary = channel.collectionIds[0] ?? null;
    if ((channel.collectionId ?? null) !== syncedPrimary) {
      candidates = channel.collectionId ? [channel.collectionId] : [];
    } else {
      candidates = channel.collectionIds;
    }
  } else {
    candidates = channel.collectionId ? [channel.collectionId] : [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    if (collections && !Object.prototype.hasOwnProperty.call(collections, id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export interface VideoItem {
  // A local lesson can precede discovery of its actual uploader.
  courseOrigin?: string;
  playlistIds?: string[];
  id: VideoId;
  channelId: ChannelId;
  channelTitle: string;
  title: string;
  url: CanonicalUrl;
  thumbnailUrl?: CanonicalUrl;
  description: string;
  publishedAt: IsoTimestamp;
  updatedAt?: IsoTimestamp;
  viewCount?: number;
  format?: import("../services/videoFormat").Format;
  durationSeconds?: number;
  discoveredAt: IsoTimestamp;
  lastSeenInFeedAt: IsoTimestamp;
  inLatestFeed: boolean; // False when video drops off YouTube's ~15-item feed but is preserved locally
  watchStatus: WatchStatus;
  watchLater: boolean;
  watchLaterAddedAt?: IsoTimestamp;
  statusUpdatedAt?: IsoTimestamp;
  lastOpenedAt?: IsoTimestamp; // Opening URL updates this ONLY — never marks watched
  notePath?: string;
  savedToOpenMarks?: boolean;
  openMarksRef?: string;
  filterOverride?: VideoFilterOverride;
}

export interface OpenTubeSettings extends RateLimitConfig {
  playback: "ask" | "browser" | "embedded";
  captureKey: "Enter" | "Y" | "off";
  retentionDays: number;
  dualFeed: boolean;
  notifyNew: boolean;
  autoRefreshEnabled: boolean;
  refreshIntervalMinutes: number; // 5..1440
  refreshOnStartup: boolean;
  requestTimeoutMs: number;
  loadRemoteThumbnails: boolean; // Privacy toggle for i.ytimg.com image requests
  defaultViewMode: ViewMode;
  defaultSortOrder: SortOrder;
  excludeShortsByDefault: boolean;
  titleOnly?: boolean;
  notesFolder: string;
  basesFilePath: string;
  includeDescriptionInNote: boolean;
  openMarksEnabled: boolean;
  openMarksMode: OpenMarksMode;
  openMarksFolder: string;
  openMarksTag: string;
}

export interface OpenTubeData {
  courses?: Record<string, import("../services/courses").Course>;
  savedSearches: import("../storage/searches").SavedSearch[];
  schemaVersion: number;
  settings: OpenTubeSettings;
  collections: Record<string, Collection>;
  channels: Record<ChannelId, Channel>;
  videos: Record<VideoId, VideoItem>;
  lastGlobalRefreshAt?: IsoTimestamp;
}

export interface ParsedFeedEntry {
  videoId: VideoId;
  channelId: ChannelId;
  channelTitle: string;
  title: string;
  url: CanonicalUrl;
  thumbnailUrl?: CanonicalUrl;
  description: string;
  publishedAt: IsoTimestamp;
  updatedAt?: IsoTimestamp;
  viewCount?: number;
  format?: import("../services/videoFormat").Format;
  durationSeconds?: number;
}

export interface ParsedAtomFeed {
  channelId?: ChannelId;
  channelTitle?: string;
  channelUrl?: CanonicalUrl;
  entries: ParsedFeedEntry[];
}

export interface ChannelRefreshResult {
  historyAdded?: number;
  historyUnavailable?: boolean;
  channelId: ChannelId;
  channelTitle: string;
  ok: boolean;
  newVideosCount: number;
  updatedVideosCount: number;
  preservedOfflineCount: number;
  duplicateEntriesSkipped: number;
  error?: string;
  fetchedAt: IsoTimestamp;
  fromCacheFallback?: boolean;
}

export interface LibraryRefreshSummary {
  startedAt: IsoTimestamp;
  completedAt: IsoTimestamp;
  totalChannels: number;
  succeeded: number;
  failed: number;
  newVideosTotal: number;
  results: ChannelRefreshResult[];
}

export interface VideoQuery {
  format?: import("../services/videoFormat").Format | "all";
  sidebarSection?: SidebarSection;
  channelId?: ChannelId | null;
  collectionId?: string | null;
  includeNestedCollections?: boolean;
  status?: StatusFilter;
  visibility?: "visible" | "hidden" | "all";
  dateRange?: DateRangeFilter;
  search?: string;
  sortOrder?: SortOrder;
  now?: Date;
}

export interface LibraryCounts {
  all: number;
  newTotal: number;
  unwatchedQueue: number;
  watching: number;
  watched: number;
  watchLater: number;
  hiddenTotal?: number;
  hiddenByChannel?: Record<ChannelId, number>;
  newByChannel: Record<ChannelId, number>;
  unwatchedByChannel: Record<ChannelId, number>;
  totalByChannel: Record<ChannelId, number>;
  newByCollection: Record<string, number>;
  unwatchedByCollection: Record<string, number>;
}

export type StoreChangeKind =
  | "channels"
  | "videos"
  | "collections"
  | "settings"
  | "save-state"
  | "refresh-state"
  | "all";

export interface StoreChangeEvent {
  kinds: Set<StoreChangeKind>;
  affectedChannelIds?: ChannelId[];
  syncWatchFields?: boolean;
  affectedVideoIds?: VideoId[];
}

export const DEFAULT_SETTINGS: OpenTubeSettings = {
  playback: "browser",
  captureKey: "Enter",
  retentionDays: 0,
  dualFeed: true,
  notifyNew: true,
  autoRefreshEnabled: false,
  refreshIntervalMinutes: 30,
  refreshOnStartup: false,
  maxConcurrentRequests: 3,
  minHostRequestIntervalMs: 350,
  requestTimeoutMs: 15000,
  loadRemoteThumbnails: false,
  defaultViewMode: "grid",
  defaultSortOrder: "newest",
  excludeShortsByDefault: false,
  titleOnly: false,
  notesFolder: "OpenTube/Videos",
  basesFilePath: "OpenTube/OpenTube Videos.base",
  includeDescriptionInNote: true,
  openMarksEnabled: true,
  openMarksMode: "auto",
  openMarksFolder: "OpenMarks",
  openMarksTag: "openmarks",
};

export function createEmptyData(
  overrides?: Partial<OpenTubeSettings>,
): OpenTubeData {
  return {
    savedSearches: [],
    schemaVersion: DATA_SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    collections: {},
    channels: {},
    videos: {},
  };
}
