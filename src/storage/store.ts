import { requireReplacementCount, validateCourse, type Course } from "../services/courses";
import { courseVideoIdsFromData, isVideoHidden, parseFilterTerms } from "../services/videoFilter";
import { Activity } from "../network/activity";
import { eligible } from "./retention";
import type { Recovery } from "./recovery";
import { validFormat, validDuration, Format } from "../services/videoFormat";
import { addSearch } from "./searches";
import {
  Channel,
  ChannelRefreshCache,
  Collection,
  createEmptyData,
  DATA_SCHEMA_VERSION,
  DEFAULT_SETTINGS,
  getChannelCollectionIds,
  OpenTubeData,
  OpenTubeSettings,
  ParsedFeedEntry,
  StoreChangeEvent,
  StoreChangeKind,
  VideoFilterOverride,
  VideoItem,
  WatchStatus,
} from "../types/models";
import {
  buildChannelFeedUrl,
  buildChannelUrl,
  buildFallbackThumbnailUrl,
  buildWatchUrl,
  isValidChannelId, isPlaylist, isSubscription,
  isValidVideoId,
  validateThumbnailUrl,
} from "../security/urlValidator";
import { checkedPath, sanitizeMultilineText, sanitizeText } from "../security/sanitizer";

export interface StorageAdapter {
  load(): Promise<unknown>;
  save(data: OpenTubeData): Promise<void>;
}

export class MemoryStorageAdapter implements StorageAdapter {
  private snapshot: string | null = null;

  constructor(initial?: OpenTubeData) {
    if (initial) {
      this.snapshot = JSON.stringify(initial);
    }
  }

  async load(): Promise<unknown> {
    if (!this.snapshot) return null;
    return JSON.parse(this.snapshot) as unknown;
  }

  async save(data: OpenTubeData): Promise<void> {
    this.snapshot = JSON.stringify(data);
  }

  getRawSnapshot(): string | null {
    return this.snapshot;
  }
}

export interface AddChannelParams {
  id: string;
  title: string;
  handle?: string;
  url?: string;
  feedUrl?: string;
  excludeShorts?: boolean;
  collectionId?: string | null;
  collectionIds?: string[];
  includeTerms?: string[];
  excludeTerms?: string[];
  addedAt?: string;
}

export interface FeedMergeSummary {
  newVideosCount: number;
  updatedVideosCount: number;
  preservedOfflineCount: number;
  duplicateEntriesSkipped: number;
  affectedVideoIds: string[];
}

export type StoreListener = (event: StoreChangeEvent) => void;

const VALID_STATUSES = new Set<WatchStatus>([
  "new",
  "unwatched",
  "watching",
  "watched",
]);

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function sanitizeSettings(raw: unknown): OpenTubeSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const viewMode = obj.defaultViewMode === "list" ? "list" : "grid";
  const sortOrder =
    obj.defaultSortOrder === "oldest" ||
    obj.defaultSortOrder === "channel" ||
    obj.defaultSortOrder === "title"
      ? obj.defaultSortOrder
      : "newest";
  const openMarksMode =
    obj.openMarksMode === "plugin-api" || obj.openMarksMode === "markdown-folder"
      ? obj.openMarksMode
      : "auto";

  return {
    playback: obj.playback === "duckduckgo" ? "ask" : obj.playback === "ask" || obj.playback === "embedded" ? obj.playback : "browser",
    captureKey: obj.captureKey==="Y" || obj.captureKey==="off" ? obj.captureKey : DEFAULT_SETTINGS.captureKey,
    retentionDays: typeof obj.retentionDays === "number" && [30,90,180,365].includes(obj.retentionDays) ? obj.retentionDays : 0,
    dualFeed: obj.dualFeed !== false,
    notifyNew: obj.notifyNew !== false,
    autoRefreshEnabled:
      typeof obj.autoRefreshEnabled === "boolean"
        ? obj.autoRefreshEnabled
        : DEFAULT_SETTINGS.autoRefreshEnabled,
    refreshIntervalMinutes: clampNumber(
      obj.refreshIntervalMinutes,
      DEFAULT_SETTINGS.refreshIntervalMinutes,
      5,
      1440,
    ),
    refreshOnStartup:
      typeof obj.refreshOnStartup === "boolean"
        ? obj.refreshOnStartup
        : DEFAULT_SETTINGS.refreshOnStartup,
    maxConcurrentRequests: clampNumber(
      obj.maxConcurrentRequests,
      DEFAULT_SETTINGS.maxConcurrentRequests,
      1,
      6,
    ),
    minHostRequestIntervalMs: clampNumber(
      obj.minHostRequestIntervalMs,
      DEFAULT_SETTINGS.minHostRequestIntervalMs,
      100,
      10000,
    ),
    requestTimeoutMs: clampNumber(
      obj.requestTimeoutMs,
      DEFAULT_SETTINGS.requestTimeoutMs,
      3000,
      60000,
    ),
    loadRemoteThumbnails:
      typeof obj.loadRemoteThumbnails === "boolean"
        ? obj.loadRemoteThumbnails
        : DEFAULT_SETTINGS.loadRemoteThumbnails,
    defaultViewMode: viewMode,
    defaultSortOrder: sortOrder,
    excludeShortsByDefault:
      typeof obj.excludeShortsByDefault === "boolean"
        ? obj.excludeShortsByDefault
        : DEFAULT_SETTINGS.excludeShortsByDefault,
    titleOnly: obj.titleOnly === true,
    notesFolder:
      typeof obj.notesFolder === "string" && obj.notesFolder.trim()
        ? obj.notesFolder.trim()
        : DEFAULT_SETTINGS.notesFolder,
    basesFilePath:
      typeof obj.basesFilePath === "string" && obj.basesFilePath.trim()
        ? obj.basesFilePath.trim()
        : DEFAULT_SETTINGS.basesFilePath,
    includeDescriptionInNote:
      typeof obj.includeDescriptionInNote === "boolean"
        ? obj.includeDescriptionInNote
        : DEFAULT_SETTINGS.includeDescriptionInNote,
    openMarksEnabled:
      typeof obj.openMarksEnabled === "boolean"
        ? obj.openMarksEnabled
        : DEFAULT_SETTINGS.openMarksEnabled,
    openMarksMode,
    openMarksFolder:
      typeof obj.openMarksFolder === "string" && obj.openMarksFolder.trim()
        ? obj.openMarksFolder.trim()
        : DEFAULT_SETTINGS.openMarksFolder,
    openMarksTag:
      typeof obj.openMarksTag === "string" && obj.openMarksTag.trim()
        ? obj.openMarksTag.trim()
        : DEFAULT_SETTINGS.openMarksTag,
  };
}

/**
 * Validates and migrates raw persisted JSON into a clean, invariant-preserving OpenTubeData object.
 */
export function normalizePersistedData(raw: unknown): OpenTubeData {
  if (!raw || typeof raw !== "object") {
    return createEmptyData();
  }

  const obj = raw as Record<string, unknown>;
  const data = createEmptyData();
  data.schemaVersion = DATA_SCHEMA_VERSION;
  data.settings = sanitizeSettings(obj.settings);
  if (Array.isArray(obj.savedSearches)) {
    for (const item of obj.savedSearches) addSearch(data.savedSearches, item);
  }

  if (typeof obj.lastGlobalRefreshAt === "string") {
    data.lastGlobalRefreshAt = obj.lastGlobalRefreshAt;
  }

  // 1. Collections
  if (obj.collections && typeof obj.collections === "object") {
    for (const [id, rawCol] of Object.entries(obj.collections as Record<string, unknown>)) {
      if (!rawCol || typeof rawCol !== "object") continue;
      const c = rawCol as Record<string, unknown>;
      const colId = typeof c.id === "string" && c.id.trim() ? c.id.trim() : id;
      if (colId in Object.prototype) continue;
      const name = sanitizeText(typeof c.name === "string" ? c.name : "", 100);
      if (!name) continue;
      data.collections[colId] = {
        id: colId,
        name,
        parentId: typeof c.parentId === "string" && c.parentId !== colId ? c.parentId : null,
        sortOrder: typeof c.sortOrder === "number" && Number.isFinite(c.sortOrder) ? c.sortOrder : 0,
        collapsed: Boolean(c.collapsed),
        createdAt: typeof c.createdAt === "string" ? c.createdAt : new Date().toISOString(),
      };
    }

    // Repair orphaned or cyclic parentIds
    for (const col of Object.values(data.collections)) {
      if (col.parentId && !Object.prototype.hasOwnProperty.call(data.collections,col.parentId)) {
        col.parentId = null;
      }
      const seen = new Set<string>([col.id]);
      let cursor = col.parentId;
      while (cursor) {
        if (seen.has(cursor)) {
          col.parentId = null;
          break;
        }
        seen.add(cursor);
        cursor = data.collections[cursor]?.parentId ?? null;
      }
    }
  }

  // 2. Channels
  if (obj.channels && typeof obj.channels === "object") {
    for (const [id, rawCh] of Object.entries(obj.channels as Record<string, unknown>)) {
      if (!rawCh || typeof rawCh !== "object") continue;
      const ch = rawCh as Record<string, unknown>;
      const channelId = typeof ch.id === "string" ? ch.id.trim() : id.trim();
      if (!isSubscription(channelId)) continue;

      const excludeShorts = !isPlaylist(channelId) && Boolean(ch.excludeShorts);
      const rawCollectionIds = Array.isArray(ch.collectionIds)
        ? ch.collectionIds
        : typeof ch.collectionId === "string" && ch.collectionId
          ? [ch.collectionId]
          : [];
      const collectionIds: string[] = [];
      const seenCols = new Set<string>();
      for (const rawColId of rawCollectionIds) {
        if (typeof rawColId !== "string") continue;
        const cid = rawColId.trim();
        if (!cid || seenCols.has(cid)) continue;
        if (Object.prototype.hasOwnProperty.call(data.collections, cid)) {
          seenCols.add(cid);
          collectionIds.push(cid);
        }
      }
      const collectionId = collectionIds[0] ?? null;
      const includeTerms = parseFilterTerms(ch.includeTerms);
      const excludeTerms = parseFilterTerms(ch.excludeTerms);

      let cachedFeed: ChannelRefreshCache | undefined;
      if (ch.cachedFeed && typeof ch.cachedFeed === "object") {
        const cf = ch.cachedFeed as Record<string, unknown>;
        if (typeof cf.fetchedAt === "string") {
          cachedFeed = {
            fetchedAt: cf.fetchedAt,
            feedTitle: typeof cf.feedTitle === "string" ? sanitizeText(cf.feedTitle, 160) : undefined,
            entryCount: typeof cf.entryCount === "number" ? cf.entryCount : 0,
            videoIds: Array.isArray(cf.videoIds)
              ? cf.videoIds.filter((v): v is string => typeof v === "string" && isValidVideoId(v))
              : [],
            etag: typeof cf.etag === "string" ? cf.etag : undefined,
            lastModified: typeof cf.lastModified === "string" ? cf.lastModified : undefined,
          };
        }
      }

      data.channels[channelId] = {
        id: channelId,
        title: sanitizeText(typeof ch.title === "string" ? ch.title : channelId, 160) || channelId,
        handle: typeof ch.handle === "string" ? sanitizeText(ch.handle, 64) : undefined,
        url: buildChannelUrl(channelId),
        feedUrl: buildChannelFeedUrl(channelId, excludeShorts),
        excludeShorts,
        collectionId,
        collectionIds,
        ...(includeTerms.length > 0 ? { includeTerms } : {}),
        ...(excludeTerms.length > 0 ? { excludeTerms } : {}),
        addedAt: typeof ch.addedAt === "string" ? ch.addedAt : new Date().toISOString(),
        lastRefreshedAt: typeof ch.lastRefreshedAt === "string" ? ch.lastRefreshedAt : undefined,
        lastSuccessfulRefreshAt:
          typeof ch.lastSuccessfulRefreshAt === "string"
            ? ch.lastSuccessfulRefreshAt
            : undefined,
        lastError: typeof ch.lastError === "string" ? sanitizeText(ch.lastError, 400) : undefined,
        consecutiveFailures:
          typeof ch.consecutiveFailures === "number" && Number.isFinite(ch.consecutiveFailures)
            ? Math.max(0, Math.floor(ch.consecutiveFailures))
            : 0,
        cachedFeed,
        intervalMinutes: typeof ch.intervalMinutes === "number" && ch.intervalMinutes >= 5 && ch.intervalMinutes <= 1440 ? Math.round(ch.intervalMinutes) : undefined,
        paused: Boolean(ch.paused),
        favorite: ch.favorite === true,
      };
    }
  }

  // 3. Videos
  if (obj.videos && typeof obj.videos === "object") {
    for (const [id, rawVid] of Object.entries(obj.videos as Record<string, unknown>)) {
      if (!rawVid || typeof rawVid !== "object") continue;
      const v = rawVid as Record<string, unknown>;
      const videoId = typeof v.id === "string" ? v.id.trim() : id.trim();
      if (!isValidVideoId(videoId) || videoId in Object.prototype) continue;

      const channelId = typeof v.channelId === "string" ? v.channelId.trim() : "";
      const courseOrigin = typeof v.courseOrigin === "string" && isPlaylist(v.courseOrigin) && !channelId
        ? v.courseOrigin : undefined;
      if (!courseOrigin && !isValidChannelId(channelId)) continue;

      const status: WatchStatus =
        typeof v.watchStatus === "string" && VALID_STATUSES.has(v.watchStatus as WatchStatus)
          ? (v.watchStatus as WatchStatus)
          : "unwatched";

      const publishedAt =
        typeof v.publishedAt === "string" && Number.isFinite(Date.parse(v.publishedAt))
          ? v.publishedAt
          : new Date().toISOString();

      const validThumb = data.settings.loadRemoteThumbnails
        ? (validateThumbnailUrl(typeof v.thumbnailUrl === "string" ? v.thumbnailUrl : undefined, videoId) ??
          buildFallbackThumbnailUrl(videoId))
        : undefined;

      data.videos[videoId] = {
        id: videoId,
        channelId,
        ...(courseOrigin ? {courseOrigin} : {}),
        playlistIds: Array.isArray(v.playlistIds) ? [...new Set(v.playlistIds.filter((p): p is string =>
          typeof p === "string" && isPlaylist(p) && !!data.channels[p]))] : undefined,
        channelTitle:
          sanitizeText(
            typeof v.channelTitle === "string"
              ? v.channelTitle
              : data.channels[channelId]?.title ?? channelId,
            160,
          ) || channelId,
        title: sanitizeText(typeof v.title === "string" ? v.title : "Untitled Video", 240) || "Untitled Video",
        url: buildWatchUrl(videoId),
        thumbnailUrl: validThumb,
        description: sanitizeMultilineText(typeof v.description === "string" ? v.description : "", 4000),
        publishedAt,
        updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : undefined,
        durationSeconds: validDuration(v.durationSeconds),
        format: validFormat(v.format),
        viewCount: typeof v.viewCount === "number" && Number.isFinite(v.viewCount) ? v.viewCount : undefined,
        discoveredAt: typeof v.discoveredAt === "string" ? v.discoveredAt : publishedAt,
        lastSeenInFeedAt: typeof v.lastSeenInFeedAt === "string" ? v.lastSeenInFeedAt : publishedAt,
        inLatestFeed: typeof v.inLatestFeed === "boolean" ? v.inLatestFeed : true,
        watchStatus: status,
        watchLater: Boolean(v.watchLater),
        watchLaterAddedAt:
          typeof v.watchLaterAddedAt === "string" ? v.watchLaterAddedAt : undefined,
        statusUpdatedAt: typeof v.statusUpdatedAt === "string" ? v.statusUpdatedAt : undefined,
        lastOpenedAt: typeof v.lastOpenedAt === "string" ? v.lastOpenedAt : undefined,
        notePath: (() => {
          if (typeof v.notePath !== "string" || !v.notePath.trim()) return undefined;
          try {
            return checkedPath(v.notePath.trim(), ".md");
          } catch {
            return undefined;
          }
        })(),
        savedToOpenMarks: Boolean(v.savedToOpenMarks),
        openMarksRef: typeof v.openMarksRef === "string" ? v.openMarksRef : undefined,
        ...(v.filterOverride === "keep" || v.filterOverride === "hide"
          ? { filterOverride: v.filterOverride }
          : {}),
      };
    }
  }

  if (obj.courses && typeof obj.courses === "object") {
    for (const [id, raw] of Object.entries(obj.courses)) {
      if (!isPlaylist(id)) continue;
      try {
        const course = validateCourse(raw);
        if (course.id === id && course.entries.every(e => !e.id || data.videos[e.id])) {
          (data.courses ??= {})[id] = course;
        }
      } catch { /* Keep unrelated notes and progress readable if one course is damaged. */ }
    }
  }
  return data;
}

/**
 * Local state store with serialized persistence, immutable viewing status across
 * feed refreshes, nested collection management, and granular change notifications.
 */
export class OpenTubeStore {
  private data: OpenTubeData = createEmptyData();
  private readonly listeners = new Set<StoreListener>();
  private saveChain: Promise<void> = Promise.resolve();
  private failedWrite = false;

  get hasSaveError(): boolean {
    return this.failedWrite;
  }

  private setSaveError(failed: boolean): void {
    if (failed === this.failedWrite) return;
    this.failedWrite = failed;
    this.emit({ kinds: new Set<StoreChangeKind>(["save-state"]) });
  }

  async retrySave(): Promise<boolean> {
    await this.saveChain;
    if (this.failedWrite) await this.scheduleSave();
    return !this.failedWrite;
  }

  constructor(private readonly adapter: StorageAdapter, readonly recovery?: Recovery) {}

  readonly activity = new Activity();
  private backingUp = false;
  async checkpoint(): Promise<void> {
    if (!this.recovery) return;
    if (this.backingUp) throw Error("A backup is running. Try again shortly.");
    this.backingUp = true;
    try {
      await this.recovery.save(this.data);
    } catch {
      throw Error("Backup failed. Check storage space and plugin folder permissions. No bulk changes were made.");
    } finally {
      this.backingUp = false;
    }
  }

  listCourses(): Course[] {
    return Object.values(this.data.courses ?? {});
  }

  private courseVideoIds() {
    return courseVideoIdsFromData(this.data);
  }

  async importCourse(input: Course): Promise<void> {
    const course = validateCourse(input);
    const existingCourse = this.data.courses?.[course.id];
    if (existingCourse) requireReplacementCount(input);
    if (
      existingCourse &&
      existingCourse.title !== existingCourse.id &&
      course.title === course.id
    ) {
      course.title = existingCourse.title;
    }
    await this.checkpoint();
    if (this.data.courses?.[course.id]) requireReplacementCount(input);
    const now = new Date().toISOString();
    const seenLessons = new Set<string>();
    for (const {id, title} of course.entries) {
      if (!id) continue;
      const existingVideo = this.data.videos[id];
      if (!existingVideo) {
        seenLessons.add(id);
        this.data.videos[id] = {
          id, title, url: buildWatchUrl(id), channelId: "", channelTitle: course.title, courseOrigin: course.id,
          description: "", publishedAt: now, discoveredAt: now, lastSeenInFeedAt: now,
          inLatestFeed: false, watchStatus: "unwatched", watchLater: false,
        };
        continue;
      }
      if (!seenLessons.has(id) && !existingVideo.channelId && existingVideo.courseOrigin) {
        if (title && (title !== id || !existingVideo.title)) {
          existingVideo.title = title;
          seenLessons.add(id);
        }
        if (existingVideo.courseOrigin === course.id) {
          existingVideo.channelTitle = course.title;
        }
      }
    }
    (this.data.courses ??= {})[course.id] = course;
    await this.scheduleSave();
    this.emit({kinds:new Set(["all"])});
    if (this.hasSaveError) throw Error("Course changes are in memory. Retry save before closing Obsidian.");
  }

  async removeCourse(courseId: string): Promise<boolean> {
    const id = courseId.trim();
    if (!this.data.courses?.[id]) return false;
    await this.checkpoint();
    const target = this.data.courses?.[id];
    if (!target) return false;
    delete this.data.courses[id];
    await this.scheduleSave();
    if (this.hasSaveError) {
      if (!this.data.courses?.[id]) {
        (this.data.courses ??= {})[id] = target;
      }
      this.emit({kinds:new Set(["all"])});
      throw Error("Unable to save course removal. Check storage space and permissions, then try again.");
    }
    this.emit({kinds:new Set(["all"])});
    return true;
  }

  cleanupCandidates(now = Date.now()) {
    const lessons = this.courseVideoIds();
    return this.listVideos().filter(v => !lessons.has(v.id) && eligible(v, this.data.settings.retentionDays, now));
  }

  async cleanup(reviewed: ReadonlySet<string>): Promise<number> {
    if (!reviewed.size || !this.cleanupCandidates().some(v => reviewed.has(v.id))) return 0;
    await this.checkpoint();
    const remove = this.cleanupCandidates().filter(v => reviewed.has(v.id));
    for (const v of remove) delete this.data.videos[v.id];
    if (remove.length) {
      await this.scheduleSave();
      this.emit({kinds:new Set(["all"])});
    }
    return remove.length;
  }

  async load(): Promise<OpenTubeData> {
    const raw = await this.adapter.load();
    this.data = normalizePersistedData(raw);
    this.emit({ kinds: new Set<StoreChangeKind>(["all"]) });
    return this.data;
  }

  getData(): OpenTubeData {
    return this.data;
  }

  getSettings(): OpenTubeSettings {
    return this.data.settings;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: StoreChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.error("[OpenTube] Store listener error:", error);
      }
    }
  }

  private pendingSnapshot = false;

  private scheduleSave(): Promise<void> {
    // All mutations before the next write starts share that snapshot.
    if (this.pendingSnapshot) return this.saveChain;
    this.pendingSnapshot = true;
    this.saveChain = this.saveChain
      .then(async () => {
        this.pendingSnapshot = false;
        await this.adapter.save(structuredClone(this.data));
        this.setSaveError(false);
      })
      .catch((error) => {
        this.setSaveError(true);
        console.error("[OpenTube] Failed to persist data:", error);
      });
    return this.saveChain;
  }

  async flushSave(): Promise<void> {
    await this.retrySave();
  }

  async updateSettings(patch: Partial<OpenTubeSettings>): Promise<OpenTubeSettings> {
    this.data.settings = sanitizeSettings({
      ...this.data.settings,
      ...patch,
    });
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["settings"]) });
    return this.data.settings;
  }

  // ---------- Collections ----------

  listCollections(): Collection[] {
    return Object.values(this.data.collections).sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name);
    });
  }

  getCollection(id: string): Collection | undefined {
    return this.data.collections[id];
  }

  getCollectionPath(id: string | null): string {
    if (!id) return "";
    const parts: string[] = [];
    const seen = new Set<string>();
    let current: Collection | undefined = this.data.collections[id];
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      parts.unshift(current.name);
      current = current.parentId ? this.data.collections[current.parentId] : undefined;
    }
    return parts.join("/");
  }

  getChannelCollectionIds(channelId: string): string[] {
    return getChannelCollectionIds(this.data.channels[channelId], this.data.collections);
  }

  getChannelCollectionPaths(channelId: string): string[] {
    return this.getChannelCollectionIds(channelId)
      .map((cid) => this.getCollectionPath(cid))
      .filter(Boolean);
  }

  private normalizeValidCollectionIds(ids: readonly (string | null | undefined)[]): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of ids) {
      if (typeof raw !== "string") continue;
      const cid = raw.trim();
      if (!cid || seen.has(cid) || !Object.prototype.hasOwnProperty.call(this.data.collections, cid)) {
        continue;
      }
      seen.add(cid);
      out.push(cid);
    }
    return out;
  }

  private assignChannelCollections(channel: Channel, ids: readonly (string | null | undefined)[]): void {
    const valid = this.normalizeValidCollectionIds(ids);
    channel.collectionIds = valid;
    channel.collectionId = valid[0] ?? null;
  }

  getCollectionSubtreeIds(collectionId: string): Set<string> {
    const result = new Set<string>();
    if (!this.data.collections[collectionId]) return result;
    const queue = [collectionId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (result.has(id)) continue;
      result.add(id);
      for (const col of Object.values(this.data.collections)) {
        if (col.parentId === id && !result.has(col.id)) {
          queue.push(col.id);
        }
      }
    }
    return result;
  }

  async createCollection(name: string, parentId: string | null = null): Promise<Collection> {
    const cleanName = sanitizeText(name, 100);
    if (!cleanName) {
      throw new Error("Collection name cannot be empty.");
    }
    const validParent = parentId && this.data.collections[parentId] ? parentId : null;
    const siblings = Object.values(this.data.collections).filter(
      (c) => c.parentId === validParent,
    );
    const id = generateId("col");
    const collection: Collection = {
      id,
      name: cleanName,
      parentId: validParent,
      sortOrder: siblings.length,
      collapsed: false,
      createdAt: new Date().toISOString(),
    };
    this.data.collections[id] = collection;
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["collections"]) });
    return collection;
  }

  async renameCollection(id: string, name: string): Promise<Collection> {
    const col = this.data.collections[id];
    if (!col) throw new Error("Collection not found.");
    const cleanName = sanitizeText(name, 100);
    if (!cleanName) throw new Error("Collection name cannot be empty.");
    col.name = cleanName;
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["collections"]) });
    return col;
  }

  async moveCollection(id: string, newParentId: string | null): Promise<Collection> {
    const col = this.data.collections[id];
    if (!col) throw new Error("Collection not found.");
    if (newParentId !== null) {
      if (!this.data.collections[newParentId]) {
        throw new Error("Target parent collection does not exist.");
      }
      const subtree = this.getCollectionSubtreeIds(id);
      if (subtree.has(newParentId)) {
        throw new Error("Cannot move a collection into itself or one of its descendants.");
      }
    }
    col.parentId = newParentId;
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["collections"]) });
    return col;
  }

  async toggleCollectionCollapsed(id: string): Promise<boolean> {
    const col = this.data.collections[id];
    if (!col) return false;
    col.collapsed = !col.collapsed;
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["collections"]) });
    return col.collapsed;
  }

  async deleteCollection(id: string): Promise<void> {
    if (!this.data.collections[id]) return;
    await this.checkpoint();
    const col = this.data.collections[id];
    if (!col) return;
    const fallbackParent = col.parentId;
    for (const child of Object.values(this.data.collections)) {
      if (child.parentId === id) {
        child.parentId = fallbackParent;
      }
    }
    for (const ch of Object.values(this.data.channels)) {
      const currentIds = getChannelCollectionIds(ch, this.data.collections);
      if (!currentIds.includes(id)) continue;
      const nextIds = currentIds.flatMap((cid) =>
        cid === id ? (fallbackParent ? [fallbackParent] : []) : [cid],
      );
      delete this.data.collections[id];
      this.assignChannelCollections(ch, nextIds);
      this.data.collections[id] = col;
    }
    delete this.data.collections[id];
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["collections", "channels"]) });
  }

  // ---------- Channels ----------

  listChannels(): Channel[] {
    return Object.values(this.data.channels).sort((a, b) =>
      a.title.localeCompare(b.title),
    );
  }

  getChannel(channelId: string): Channel | undefined {
    return this.data.channels[channelId];
  }

  async addChannel(params: AddChannelParams): Promise<{ channel: Channel; created: boolean }> {
    const channelId = params.id.trim();
    if (!isSubscription(channelId)) {
      throw new Error(`Invalid YouTube channel ID: ${params.id}`);
    }

    const existing = this.data.channels[channelId];
    if (existing) {
      // Avoid duplicating channel; allow updating collections or handle if provided
      if (params.collectionIds !== undefined) {
        const merged = [...getChannelCollectionIds(existing, this.data.collections), ...params.collectionIds];
        this.assignChannelCollections(existing, merged);
      } else if (params.collectionId !== undefined) {
        if (params.collectionId === null) {
          this.assignChannelCollections(existing, []);
        } else {
          const merged = [...getChannelCollectionIds(existing, this.data.collections), params.collectionId];
          this.assignChannelCollections(existing, merged);
        }
      }
      if (params.handle && !existing.handle) {
        existing.handle = sanitizeText(params.handle, 64);
      }
      await this.scheduleSave();
      this.emit({
        kinds: new Set<StoreChangeKind>(["channels"]),
        affectedChannelIds: [channelId],
      });
      return { channel: existing, created: false };
    }

    const excludeShorts = !isPlaylist(channelId) && (params.excludeShorts ?? this.data.settings.excludeShortsByDefault);
    const collectionIds = this.normalizeValidCollectionIds(
      params.collectionIds !== undefined
        ? params.collectionIds
        : params.collectionId
          ? [params.collectionId]
          : [],
    );
    const collectionId = collectionIds[0] ?? null;
    const includeTerms = parseFilterTerms(params.includeTerms);
    const excludeTerms = parseFilterTerms(params.excludeTerms);

    const channel: Channel = {
      id: channelId,
      title: sanitizeText(params.title, 160) || channelId,
      handle: params.handle ? sanitizeText(params.handle, 64) : undefined,
      url: buildChannelUrl(channelId),
      feedUrl: buildChannelFeedUrl(channelId, excludeShorts),
      excludeShorts,
      collectionId,
      collectionIds,
      ...(includeTerms.length > 0 ? { includeTerms } : {}),
      ...(excludeTerms.length > 0 ? { excludeTerms } : {}),
      addedAt: params.addedAt ?? new Date().toISOString(),
      consecutiveFailures: 0,
      paused: false,
    };

    this.data.channels[channelId] = channel;
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["channels"]),
      affectedChannelIds: [channelId],
    });
    return { channel, created: true };
  }

  // Keep API history separate from the Atom snapshot and conditional request headers.
  async setVideoMetadata(id: string, format?: Format, durationSeconds?: number): Promise<void> {
    const video = this.getVideo(id);
    if (!video) throw Error("Video missing");
    video.format = validFormat(format);
    video.durationSeconds = validDuration(durationSeconds);
    await this.scheduleSave();
    this.emit({kinds:new Set(["videos"]), affectedVideoIds:[id]});
  }

  async addHistory(channelId: string, entries: ParsedFeedEntry[]): Promise<number> {
    const channel = this.getChannel(channelId);
    if (!channel) throw Error("Channel missing");
    const now = new Date().toISOString();
    const ids: string[] = [];
    let added = 0;
    for (const entry of entries) {
      const id = entry.videoId;
      if (entry.channelId !== channelId || !isValidVideoId(id)) continue;
      const existing = this.data.videos[id];
      if (existing) {
        if (existing.channelId !== channelId) continue;
        if ((!existing.durationSeconds && entry.durationSeconds) || (!existing.format && entry.format)) {
          existing.durationSeconds ??= validDuration(entry.durationSeconds);
          existing.format ??= validFormat(entry.format);
          ids.push(id);
        }
        continue;
      }
      added++;
      this.data.videos[id] = {
        id, channelId, channelTitle: channel.title, title: entry.title, url: buildWatchUrl(id),
        format: validFormat(entry.format), durationSeconds: validDuration(entry.durationSeconds),
        description: entry.description, publishedAt: entry.publishedAt, discoveredAt: now,
        lastSeenInFeedAt: now, inLatestFeed: false, watchStatus: "unwatched", watchLater: false,
      };
      ids.push(id);
    }
    if (ids.length) {
      await this.scheduleSave();
      this.emit({kinds:new Set(["videos"]), affectedChannelIds:[channelId], affectedVideoIds:ids});
    }
    return added;
  }

  async updateChannel(
    channelId: string,
    patch: Partial<
      Pick<
        Channel,
        | "title"
        | "collectionId"
        | "collectionIds"
        | "includeTerms"
        | "excludeTerms"
        | "excludeShorts"
        | "paused"
        | "favorite"
        | "handle"
        | "intervalMinutes"
      >
    >,
  ): Promise<Channel> {
    const channel = this.data.channels[channelId];
    if (!channel) throw new Error(`Channel not found: ${channelId}`);

    let filtersChanged = false;
    if (patch.title !== undefined) {
      const clean = sanitizeText(patch.title, 160);
      if (clean) channel.title = clean;
    }
    if (patch.handle !== undefined) {
      channel.handle = patch.handle ? sanitizeText(patch.handle, 64) : undefined;
    }
    if (patch.collectionIds !== undefined) {
      this.assignChannelCollections(channel, patch.collectionIds);
    } else if (patch.collectionId !== undefined) {
      this.assignChannelCollections(channel, patch.collectionId ? [patch.collectionId] : []);
    }
    if ("includeTerms" in patch) {
      const parsed = parseFilterTerms(patch.includeTerms);
      if (parsed.length > 0) channel.includeTerms = parsed;
      else delete channel.includeTerms;
      filtersChanged = true;
    }
    if ("excludeTerms" in patch) {
      const parsed = parseFilterTerms(patch.excludeTerms);
      if (parsed.length > 0) channel.excludeTerms = parsed;
      else delete channel.excludeTerms;
      filtersChanged = true;
    }
    if (patch.excludeShorts !== undefined) {
      if (channel.excludeShorts !== patch.excludeShorts) channel.cachedFeed = undefined;
      channel.excludeShorts = Boolean(patch.excludeShorts);
      channel.feedUrl = buildChannelFeedUrl(channel.id, channel.excludeShorts);
    }
    if (patch.favorite !== undefined) channel.favorite = patch.favorite;
    if ("intervalMinutes" in patch) channel.intervalMinutes = patch.intervalMinutes ?
      Math.round(clampNumber(patch.intervalMinutes, 30, 5, 1440)) : undefined;
    if (patch.paused !== undefined) {
      channel.paused = Boolean(patch.paused);
    }

    await this.scheduleSave();
    const kinds = new Set<StoreChangeKind>(["channels"]);
    if (filtersChanged) kinds.add("videos");
    this.emit({
      kinds,
      affectedChannelIds: [channelId],
    });
    return channel;
  }

  async addChannelToCollection(channelId: string, collectionId: string): Promise<Channel> {
    const channel = this.data.channels[channelId];
    if (!channel) throw new Error(`Channel not found: ${channelId}`);
    if (!this.data.collections[collectionId]) throw new Error("Collection not found.");
    const current = getChannelCollectionIds(channel, this.data.collections);
    if (current.includes(collectionId)) return channel;
    this.assignChannelCollections(channel, [...current, collectionId]);
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["channels"]),
      affectedChannelIds: [channelId],
    });
    return channel;
  }

  async removeChannelFromCollection(channelId: string, collectionId: string): Promise<Channel> {
    const channel = this.data.channels[channelId];
    if (!channel) throw new Error(`Channel not found: ${channelId}`);
    const current = getChannelCollectionIds(channel, this.data.collections);
    if (!current.includes(collectionId)) return channel;
    this.assignChannelCollections(
      channel,
      current.filter((cid) => cid !== collectionId),
    );
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["channels"]),
      affectedChannelIds: [channelId],
    });
    return channel;
  }

  async removeChannel(channelId: string, deleteVideos = false): Promise<void> {
    if (!this.data.channels[channelId]) return;
    await this.checkpoint();
    if (!this.data.channels[channelId]) return;
    delete this.data.channels[channelId];
    const affectedVideoIds: string[] = [];
    if (deleteVideos || isPlaylist(channelId)) {
      const lessons = this.courseVideoIds();
      for (const [vidId, video] of Object.entries(this.data.videos)) {
        const member = video.playlistIds?.includes(channelId);
        if (member) {
          video.playlistIds = video.playlistIds?.filter(p => p !== channelId);
          affectedVideoIds.push(vidId);
        }
        if (deleteVideos && !lessons.has(vidId) && (member || video.channelId === channelId) &&
            !this.data.channels[video.channelId] && !video.playlistIds?.length) {
          delete this.data.videos[vidId];
          affectedVideoIds.push(vidId);
        }
      }
    }
    await this.scheduleSave();
    const kinds = new Set<StoreChangeKind>(["channels"]);
    if (affectedVideoIds.length > 0) kinds.add("videos");
    this.emit({
      kinds,
      affectedChannelIds: [channelId],
      affectedVideoIds,
    });
  }

  // ---------- Feed Merge & Refresh State ----------

  /**
   * Merges freshly parsed Atom feed entries for a channel into the local library.
   * Guarantees:
   * - Duplicate video IDs are prevented.
   * - Newly discovered videos start as `watchStatus: "new"`.
   * - Existing videos NEVER have `watchStatus`, `watchLater`, `notePath`, or `lastOpenedAt` reset.
   * - Previously discovered videos missing from the latest ~15-item feed are preserved (`inLatestFeed = false`).
   */
  async mergeFeedEntries(
    channelId: string,
    entries: ParsedFeedEntry[],
    fetchedAt: string,
    meta?: {
      feedTitle?: string;
      etag?: string;
      lastModified?: string;
      duplicateEntriesSkipped?: number;
    },
  ): Promise<FeedMergeSummary> {
    const channel = this.data.channels[channelId];
    if (!channel) {
      throw new Error(`Cannot merge feed for unknown channel: ${channelId}`);
    }

    if (meta?.feedTitle) {
      const cleanTitle = sanitizeText(meta.feedTitle, 160);
      if (cleanTitle) channel.title = cleanTitle;
    }

    const latestIds = new Set<string>();
    const affectedVideoIds: string[] = [];
    const enrolledIds = this.courseVideoIds();
    let newVideosCount = 0;
    let updatedVideosCount = 0;
    let duplicateEntriesSkipped = meta?.duplicateEntriesSkipped ?? 0;

    for (const entry of entries) {
      if (!isValidVideoId(entry.videoId)) continue;
      if (latestIds.has(entry.videoId)) {
        duplicateEntriesSkipped += 1;
        continue;
      }
      latestIds.add(entry.videoId);

      const allowThumbs = this.data.settings.loadRemoteThumbnails;
      const resolvedThumb = allowThumbs
        ? (validateThumbnailUrl(entry.thumbnailUrl, entry.videoId) ??
          buildFallbackThumbnailUrl(entry.videoId))
        : undefined;

      const existing = this.data.videos[entry.videoId];
      if (!existing) {
        const video: VideoItem = {
          id: entry.videoId,
          channelId: isPlaylist(channelId) ? entry.channelId : channel.id,
          playlistIds: isPlaylist(channelId) ? [channelId] : undefined,
          channelTitle: entry.channelTitle || channel.title,
          title: entry.title,
          url: buildWatchUrl(entry.videoId),
          thumbnailUrl: resolvedThumb,
          description: entry.description,
          publishedAt: entry.publishedAt,
          updatedAt: entry.updatedAt,
          format: validFormat(entry.format), durationSeconds: validDuration(entry.durationSeconds),
          viewCount: entry.viewCount,
          discoveredAt: fetchedAt,
          lastSeenInFeedAt: fetchedAt,
          inLatestFeed: true,
          watchStatus: "new",
          watchLater: false,
        };
        this.data.videos[entry.videoId] = video;
        if (!isVideoHidden(video, this.data, enrolledIds)) {
          newVideosCount += 1;
        }
        affectedVideoIds.push(entry.videoId);
      } else {
        // Update mutable metadata only; NEVER reset viewing status or user flags!
        let changed = false;
        if (existing.courseOrigin && isValidChannelId(entry.channelId)) {
          existing.channelId = entry.channelId;
          existing.publishedAt = entry.publishedAt;
          delete existing.courseOrigin;
          changed = true;
        }
        if (isPlaylist(channelId) && !existing.playlistIds?.includes(channelId)) {
          (existing.playlistIds ??= []).push(channelId);
          changed = true;
        }
        if (!existing.durationSeconds && entry.durationSeconds) { existing.durationSeconds = entry.durationSeconds; changed = true; }
        if (!existing.format && entry.format) { existing.format = entry.format; changed = true; }
        const nextTitle = entry.title || existing.title;
        const nextChannelTitle = entry.channelTitle || channel.title;
        const nextThumb = allowThumbs
          ? (validateThumbnailUrl(entry.thumbnailUrl, entry.videoId) ??
            existing.thumbnailUrl ??
            buildFallbackThumbnailUrl(entry.videoId))
          : undefined;

        if (existing.title !== nextTitle) {
          existing.title = nextTitle;
          changed = true;
        }
        if (existing.channelTitle !== nextChannelTitle) {
          existing.channelTitle = nextChannelTitle;
          changed = true;
        }
        if (entry.description && existing.description !== entry.description) {
          existing.description = entry.description;
          changed = true;
        }
        if (existing.thumbnailUrl !== nextThumb) {
          existing.thumbnailUrl = nextThumb;
          changed = true;
        }
        if (entry.updatedAt && existing.updatedAt !== entry.updatedAt) {
          existing.updatedAt = entry.updatedAt;
          changed = true;
        }
        if (entry.viewCount !== undefined && existing.viewCount !== entry.viewCount) {
          existing.viewCount = entry.viewCount;
          changed = true;
        }
        if (!existing.inLatestFeed) {
          existing.inLatestFeed = true;
          changed = true;
        }
        existing.lastSeenInFeedAt = fetchedAt;

        if (changed) {
          updatedVideosCount += 1;
          affectedVideoIds.push(entry.videoId);
        }
      }
    }

    // Preserve older discovered videos that have dropped off YouTube's ~15-item feed
    let preservedOfflineCount = 0;
    for (const video of Object.values(this.data.videos)) {
      if ((video.channelId === channelId || video.playlistIds?.includes(channelId)) && !latestIds.has(video.id)) {
        preservedOfflineCount += 1;
        const stillListed = [video.channelId,...(video.playlistIds ?? [])].some(other =>
          other !== channelId && this.data.channels[other]?.cachedFeed?.videoIds.includes(video.id));
        if (video.inLatestFeed && !stillListed) {
          video.inLatestFeed = false;
          affectedVideoIds.push(video.id);
        }
      }
    }

    channel.lastRefreshedAt = fetchedAt;
    channel.lastSuccessfulRefreshAt = fetchedAt;
    channel.lastError = undefined;
    channel.consecutiveFailures = 0;
    channel.cachedFeed = {
      fetchedAt,
      feedTitle: channel.title,
      entryCount: latestIds.size,
      videoIds: Array.from(latestIds),
      etag: meta?.etag,
      lastModified: meta?.lastModified,
    };

    await this.scheduleSave();

    const kinds = new Set<StoreChangeKind>(["channels", "refresh-state"]);
    if (affectedVideoIds.length > 0) {
      kinds.add("videos");
    }
    this.emit({
      kinds,
      affectedChannelIds: [channelId],
      affectedVideoIds,
    });

    return {
      newVideosCount,
      updatedVideosCount,
      preservedOfflineCount,
      duplicateEntriesSkipped,
      affectedVideoIds,
    };
  }

  async recordChannelNotModified(channelId: string, checkedAt: string): Promise<void> {
    const channel = this.data.channels[channelId];
    if (!channel) return;
    channel.lastRefreshedAt = checkedAt;
    channel.lastSuccessfulRefreshAt = checkedAt;
    channel.lastError = undefined;
    channel.consecutiveFailures = 0;
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["channels", "refresh-state"]),
      affectedChannelIds: [channelId],
    });
  }

  async recordChannelRefreshFailure(
    channelId: string,
    errorMessage: string,
    attemptedAt: string,
  ): Promise<void> {
    const channel = this.data.channels[channelId];
    if (!channel) return;
    channel.lastRefreshedAt = attemptedAt;
    channel.lastError = sanitizeText(errorMessage, 300) || "Feed refresh failed.";
    channel.consecutiveFailures += 1;
    // Cached feed and previously discovered videos remain completely untouched.
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["channels", "refresh-state"]),
      affectedChannelIds: [channelId],
    });
  }

  async recordGlobalRefreshCompleted(timestamp: string): Promise<void> {
    this.data.lastGlobalRefreshAt = timestamp;
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["refresh-state"]) });
  }

  // ---------- Video Viewing Status & Actions ----------

  getVideo(videoId: string): VideoItem | undefined {
    return Object.prototype.hasOwnProperty.call(this.data.videos,videoId) ? this.data.videos[videoId] : undefined;
  }

  async saveSearch(name: string, query: import("../types/models").VideoQuery): Promise<boolean> {
    if (!addSearch(this.data.savedSearches, {name,query})) return false;
    await this.scheduleSave();
    this.emit({ kinds: new Set(["all"]) });
    return true;
  }

  async deleteSearch(name: string): Promise<void> {
    this.data.savedSearches = this.data.savedSearches.filter(item => item.name !== name);
    await this.scheduleSave();
    this.emit({ kinds: new Set(["all"]) });
  }

  listVideos(): VideoItem[] {
    return Object.values(this.data.videos);
  }

  async setVideoFilterOverride(
    videoId: string,
    override: VideoFilterOverride | null,
  ): Promise<VideoItem> {
    const video = this.data.videos[videoId];
    if (!video) throw new Error(`Video not found: ${videoId}`);
    if (override !== null && override !== "keep" && override !== "hide") {
      throw new Error("Invalid filter override.");
    }
    const next = override ?? undefined;
    if (video.filterOverride === next) return video;
    if (next) video.filterOverride = next;
    else delete video.filterOverride;
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedChannelIds: video.channelId ? [video.channelId] : undefined,
      affectedVideoIds: [videoId],
    });
    return video;
  }

  async bulkUpdate(
    ids: ReadonlySet<string>,
    action: WatchStatus | "later" | "remove_later" | "keep" | "hide" | "reset_filter",
  ): Promise<number> {
    const isFilterAction = action === "keep" || action === "hide" || action === "reset_filter";
    const actionable = [...ids].some(id => {
      const v = this.data.videos[id];
      if (!v || !isValidVideoId(id)) return false;
      if (isFilterAction) {
        const target = action === "reset_filter" ? undefined : action;
        return v.filterOverride !== target;
      }
      if (action === "later" || action === "remove_later") return v.watchLater !== (action === "later");
      return VALID_STATUSES.has(action) && v.watchStatus !== action;
    });
    if (!actionable) return 0;
    await this.checkpoint();
    const changed: string[] = [];
    const channels = new Set<string>();
    const now = new Date().toISOString();
    for (const id of ids) {
      if (!Object.prototype.hasOwnProperty.call(this.data.videos, id)) continue;
      const video = this.data.videos[id];
      if (isFilterAction) {
        const target = action === "reset_filter" ? undefined : action;
        if (video.filterOverride === target) continue;
        if (target) video.filterOverride = target;
        else delete video.filterOverride;
      } else if (action === "later" || action === "remove_later") {
        const later = action === "later";
        if (video.watchLater === later) continue;
        video.watchLater = later;
        video.watchLaterAddedAt = later ? now : undefined;
      } else {
        if (!VALID_STATUSES.has(action) || video.watchStatus === action) continue;
        video.watchStatus = action;
        video.statusUpdatedAt = now;
      }
      changed.push(id);
      if (video.channelId) channels.add(video.channelId);
    }
    if (!changed.length) return 0;
    await this.scheduleSave();
    this.emit({ syncWatchFields: !isFilterAction, kinds: new Set(["videos"]), affectedChannelIds: [...channels], affectedVideoIds: changed });
    return changed.length;
  }

  async setVideoStatus(videoId: string, status: WatchStatus): Promise<VideoItem> {
    const video = this.data.videos[videoId];
    if (!video) throw new Error(`Video not found: ${videoId}`);
    if (!VALID_STATUSES.has(status)) {
      throw new Error(`Invalid watch status: ${status}`);
    }
    if (video.watchStatus === status) return video;

    video.watchStatus = status;
    video.statusUpdatedAt = new Date().toISOString();
    await this.scheduleSave();
    this.emit({ syncWatchFields: true,
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedChannelIds: [video.channelId],
      affectedVideoIds: [videoId],
    });
    return video;
  }

  async toggleWatchLater(videoId: string, forceValue?: boolean): Promise<VideoItem> {
    const video = this.data.videos[videoId];
    if (!video) throw new Error(`Video not found: ${videoId}`);
    const next = forceValue !== undefined ? Boolean(forceValue) : !video.watchLater;
    if (video.watchLater === next) return video;

    video.watchLater = next;
    video.watchLaterAddedAt = next ? new Date().toISOString() : undefined;
    await this.scheduleSave();
    this.emit({ syncWatchFields: true,
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedChannelIds: [video.channelId],
      affectedVideoIds: [videoId],
    });
    return video;
  }

  /**
   * Records that the user opened a video link externally.
   * CRITICAL INVARIANT: Opening a URL NEVER marks a video as "watched".
   */
  async recordVideoOpened(
    videoId: string,
    openedAt: string = new Date().toISOString(),
  ): Promise<VideoItem> {
    const video = this.data.videos[videoId];
    if (!video) throw new Error(`Video not found: ${videoId}`);
    video.lastOpenedAt = openedAt;
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedVideoIds: [videoId],
    });
    return video;
  }

  /**
   * Clears "New" status by transitioning "new" -> "unwatched" without marking anything watched.
   */
  async markNewAsUnwatched(videoIds: ReadonlySet<string>): Promise<number> {
    if (![...videoIds].some(id => this.data.videos[id]?.watchStatus === "new")) return 0;
    await this.checkpoint();
    const now = new Date().toISOString();
    const affectedVideoIds: string[] = [];
    const affectedChannelIds = new Set<string>();

    for (const video of Object.values(this.data.videos)) {
      if (video.watchStatus !== "new") continue;
      if (!videoIds.has(video.id)) continue;
      video.watchStatus = "unwatched";
      video.statusUpdatedAt = now;
      affectedVideoIds.push(video.id);
      affectedChannelIds.add(video.channelId);
    }

    if (affectedVideoIds.length === 0) return 0;

    await this.scheduleSave();
    this.emit({ syncWatchFields: true,
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedChannelIds: Array.from(affectedChannelIds),
      affectedVideoIds,
    });
    return affectedVideoIds.length;
  }

  async relocateVideoNotes(resolve: (path:string) => string | null | undefined): Promise<void> {
    const changed: string[] = [];
    for (const video of this.listVideos()) {
      if (!video.notePath) continue;
      const next = resolve(video.notePath);
      if (!next || next === video.notePath) continue;
      video.notePath = next;
      changed.push(video.id);
    }
    if (!changed.length) return;
    await this.scheduleSave();
    this.emit({kinds:new Set(["videos"]), affectedVideoIds:changed});
  }

  async linkVideoNote(videoId: string, notePath: string): Promise<VideoItem> {
    const video = this.data.videos[videoId];
    if (!video) throw new Error(`Video not found: ${videoId}`);
    video.notePath = notePath;
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedVideoIds: [videoId],
    });
    return video;
  }

  // A bookmark can be a file, a plugin URL or a marker without a path.
  // Only vault paths participate in file events. Never touch watch or note fields.
  async reconcileBookmarks(resolve: (ref: string | undefined, id: string) => string | undefined | null): Promise<void> {
    const changed: string[] = [];
    for (const video of this.listVideos()) {
      if (!video.savedToOpenMarks && !video.openMarksRef) continue;
      const next = resolve(video.openMarksRef, video.id);
      if (next === null) {
        delete video.openMarksRef;
        video.savedToOpenMarks = false;
      } else if (next !== video.openMarksRef) {
        video.openMarksRef = next;
      } else continue;
      changed.push(video.id);
    }
    if (!changed.length) return;
    await this.scheduleSave();
    this.emit({kinds:new Set(["videos"]), affectedVideoIds:changed});
  }

  async markSavedToOpenMarks(videoId: string, ref?: string): Promise<VideoItem> {
    const video = this.data.videos[videoId];
    if (!video) throw new Error(`Video not found: ${videoId}`);
    video.savedToOpenMarks = true;
    video.openMarksRef = ref;
    await this.scheduleSave();
    this.emit({
      kinds: new Set<StoreChangeKind>(["videos"]),
      affectedVideoIds: [videoId],
    });
    return video;
  }

  /**
   * Replaces or merges bulk data (used by JSON import and demo seeding).
   */
  async mergeImportedData(
    incoming: OpenTubeData,
    options: {
      validatePreview?: () => void;
      overwriteExistingStatus?: boolean;
      restoreCourseOrder?: boolean;
      restoreChannelSettings?: boolean;
      keepExistingCollections?: boolean;
      importSettings?: boolean;
    } = {},
  ): Promise<{
    collectionsAdded: number;
    channelsAdded: number;
    videosAdded: number;
    videosSkippedDuplicate: number;
    coursesAdded: number;
    coursesRestored: number;
    notesRestored: number;
  }> {
    options.validatePreview?.();
    await this.checkpoint();
    // The recovery write yields to other views. Recheck before the first mutation.
    options.validatePreview?.();
    let collectionsAdded = 0;
    let channelsAdded = 0;
    let videosAdded = 0;
    let videosSkippedDuplicate = 0;
    let coursesAdded = 0;
    let coursesRestored = 0;
    let notesRestored = 0;

    if (options.importSettings) {
      this.data.settings = sanitizeSettings(incoming.settings);
    }

    // 1. Merge collections (preserving hierarchy; map by ID or name+parent)
    const collectionIdMap = new Map<string, string>();
    const orderedCollections = Object.values(incoming.collections);

    // Multi-pass to ensure parents exist before children
    const remaining = [...orderedCollections];
    let guard = 0;
    while (remaining.length > 0 && guard < orderedCollections.length + 2) {
      guard += 1;
      for (let i = remaining.length - 1; i >= 0; i -= 1) {
        const col = remaining[i];
        if (col.parentId && !collectionIdMap.has(col.parentId) && incoming.collections[col.parentId]) {
          continue;
        }
        const mappedParent = col.parentId ? (collectionIdMap.get(col.parentId) ?? null) : null;
        const existingMatch = Object.values(this.data.collections).find(
          (c) =>
            c.id === col.id ||
            (c.name.toLowerCase() === col.name.toLowerCase() && c.parentId === mappedParent),
        );
        if (existingMatch) {
          collectionIdMap.set(col.id, existingMatch.id);
        } else {
          const newId = this.data.collections[col.id] ? generateId("col") : col.id;
          this.data.collections[newId] = {
            ...col,
            id: newId,
            parentId: mappedParent,
          };
          collectionIdMap.set(col.id, newId);
          collectionsAdded += 1;
        }
        remaining.splice(i, 1);
      }
    }

    for (const {name,query} of incoming.savedSearches ?? []) {
      const id = query.collectionId;
      addSearch(this.data.savedSearches, { name, query: {...query, collectionId: id ? collectionIdMap.get(id) ?? id : null} });
    }

    // 2. Merge channels (deduplicated by UC.../PL... channel ID, preserving existing local memberships & filters by default)
    for (const ch of Object.values(incoming.channels)) {
      if (!isSubscription(ch.id)) continue;
      const mappedCollectionIds = this.normalizeValidCollectionIds(
        getChannelCollectionIds(ch).map((cid) => collectionIdMap.get(cid) ?? null),
      );
      const existingChannel = this.data.channels[ch.id];
      if (!existingChannel) {
        const created: Channel = {
          ...ch,
          collectionId: mappedCollectionIds[0] ?? null,
          collectionIds: mappedCollectionIds,
        };
        if (ch.includeTerms?.length) created.includeTerms = [...ch.includeTerms];
        else delete created.includeTerms;
        if (ch.excludeTerms?.length) created.excludeTerms = [...ch.excludeTerms];
        else delete created.excludeTerms;
        this.data.channels[ch.id] = created;
        channelsAdded += 1;
      } else if (options.restoreChannelSettings && !options.keepExistingCollections) {
        this.assignChannelCollections(existingChannel, mappedCollectionIds);
        if (ch.includeTerms?.length) {
          existingChannel.includeTerms = [...ch.includeTerms];
        } else {
          delete existingChannel.includeTerms;
        }
        if (ch.excludeTerms?.length) {
          existingChannel.excludeTerms = [...ch.excludeTerms];
        } else {
          delete existingChannel.excludeTerms;
        }
      }
    }

    // 3. Merge videos (deduplicated by video ID; preserve existing watch status & filter override by default)
    for (const vid of Object.values(incoming.videos)) {
      if (!isValidVideoId(vid.id) || (!isValidChannelId(vid.channelId) && !(vid.courseOrigin && isPlaylist(vid.courseOrigin)))) continue;
      const existing = this.data.videos[vid.id];
      if (!existing) {
        this.data.videos[vid.id] = { ...vid };
        videosAdded += 1;
      } else {
        if (vid.playlistIds) existing.playlistIds = [...new Set([...(existing.playlistIds ?? []), ...vid.playlistIds])];
        if (!existing.notePath && vid.notePath) {
          existing.notePath = vid.notePath;
          notesRestored += 1;
        }
        videosSkippedDuplicate += 1;
        if (options.overwriteExistingStatus) {
          existing.watchStatus = vid.watchStatus;
          existing.watchLater = vid.watchLater;
          existing.watchLaterAddedAt = vid.watchLaterAddedAt;
          existing.statusUpdatedAt = vid.statusUpdatedAt;
          if (vid.filterOverride) existing.filterOverride = vid.filterOverride;
          else delete existing.filterOverride;
        }
      }
    }

    for (const course of Object.values(incoming.courses ?? {})) {
      if (!isPlaylist(course.id)) continue;
      const validated = validateCourse(course);
      if (!validated.entries.every((e) => !e.id || Boolean(this.data.videos[e.id]))) {
        continue;
      }
      const existingCourse = this.data.courses?.[validated.id];
      if (!existingCourse) {
        (this.data.courses ??= {})[validated.id] = validated;
        coursesAdded += 1;
      } else if (
        options.restoreCourseOrder &&
        JSON.stringify(existingCourse.entries) !== JSON.stringify(validated.entries)
      ) {
        const preservedTitle = existingCourse.title;
        (this.data.courses ??= {})[validated.id] = {
          id: validated.id,
          title: preservedTitle || validated.title,
          entries: validated.entries,
        };
        coursesRestored += 1;
      }
    }
    await this.scheduleSave();
    this.emit({ kinds: new Set<StoreChangeKind>(["all"]) });

    return {
      collectionsAdded,
      channelsAdded,
      videosAdded,
      videosSkippedDuplicate,
      coursesAdded,
      coursesRestored,
      notesRestored,
    };
  }
}
