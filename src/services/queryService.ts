import { formatOf } from "./videoFormat";
import {
  DateRangeFilter,
  LibraryCounts,
  OpenTubeData,
  VideoItem,
  VideoQuery,
} from "../types/models";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function getCollectionSubtree(
  data: OpenTubeData,
  rootId: string,
): Set<string> {
  const result = new Set<string>();
  if (!data.collections[rootId]) return result;
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    for (const col of Object.values(data.collections)) {
      if (col.parentId === id && !result.has(col.id)) {
        stack.push(col.id);
      }
    }
  }
  return result;
}

function getDateCutoffMs(range: DateRangeFilter, now: Date): number | null {
  if (range === "all") return null;
  if (range === "today") {
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    return startOfDay.getTime();
  }
  const nowMs = now.getTime();
  switch (range) {
    case "7d":
      return nowMs - 7 * MS_PER_DAY;
    case "30d":
      return nowMs - 30 * MS_PER_DAY;
    case "90d":
      return nowMs - 90 * MS_PER_DAY;
    case "year":
      return nowMs - 365 * MS_PER_DAY;
    default:
      return null;
  }
}

export function isUnwatchedQueueStatus(video: VideoItem): boolean {
  return (
    video.watchStatus === "new" ||
    video.watchStatus === "unwatched" ||
    video.watchStatus === "watching"
  );
}

/**
 * Filters and sorts videos efficiently across large subscription libraries.
 */
export function queryVideos(data: OpenTubeData, query: VideoQuery): VideoItem[] {
  const now = query.now ?? new Date();
  const dateCutoffMs = getDateCutoffMs(query.dateRange ?? "all", now);

  let allowedCollectionIds: Set<string> | null = null;
  if (query.collectionId) {
    allowedCollectionIds =
      query.includeNestedCollections !== false
        ? getCollectionSubtree(data, query.collectionId)
        : new Set([query.collectionId]);
  }

  const searchTokens = (query.search ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const results: VideoItem[] = [];

  for (const video of Object.values(data.videos)) {
    if (query.format && query.format !== "all" && formatOf(video) !== query.format) continue;
    // 1. Sidebar section scope
    if (query.sidebarSection === "unwatched" && !isUnwatchedQueueStatus(video)) {
      continue;
    }
    if (query.sidebarSection === "watch_later" && !video.watchLater) {
      continue;
    }
    if (query.sidebarSection === "watched" && video.watchStatus !== "watched") {
      continue;
    }

    // 2. Channel filter
    if (query.channelId && video.channelId !== query.channelId && !video.playlistIds?.includes(query.channelId)) {
      continue;
    }

    // 3. Collection filter (recursive over nested collections by default)
    if (allowedCollectionIds) {
      if (![video.channelId,...(video.playlistIds ?? [])].some(id =>
        allowedCollectionIds.has(data.channels[id]?.collectionId ?? ""))) {
        continue;
      }
    }

    // 4. Status filter
    if (query.status && query.status !== "all") {
      if (query.status === "unwatched_queue") {
        if (!isUnwatchedQueueStatus(video)) continue;
      } else if (query.status === "watch_later") {
        if (!video.watchLater) continue;
      } else if (video.watchStatus !== query.status) {
        continue;
      }
    }

    // 5. Publication date filter
    if (dateCutoffMs !== null) {
      const pubMs = Date.parse(video.publishedAt);
      if (!Number.isFinite(pubMs) || pubMs < dateCutoffMs) {
        continue;
      }
    }

    // 6. Full-text search across saved metadata
    if (searchTokens.length > 0) {
      const ch = data.channels[video.channelId];
      const colName = ch?.collectionId
        ? data.collections[ch.collectionId]?.name ?? ""
        : "";
      const lists = video.playlistIds?.map(id => data.channels[id]?.title).join(" ") ?? "";
      const haystack = `${video.title} ${video.channelTitle} ${video.description} ${video.id} ${colName} ${lists}`.toLowerCase();
      let allMatch = true;
      for (const token of searchTokens) {
        if (!haystack.includes(token)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
    }

    results.push(video);
  }

  const sortOrder = query.sortOrder ?? data.settings.defaultSortOrder;
  results.sort((a, b) => {
    switch (sortOrder) {
      case "oldest":
        return Date.parse(a.publishedAt) - Date.parse(b.publishedAt);
      case "channel": {
        const cmp = a.channelTitle.localeCompare(b.channelTitle);
        return cmp !== 0
          ? cmp
          : Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      }
      case "title":
        return a.title.localeCompare(b.title);
      case "newest":
      default:
        return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    }
  });

  return results;
}

/**
 * Computes all sidebar badge counts (global, per-channel, and rolled-up nested collections)
 * in a single linear pass over videos + ancestor walk over collections.
 */
export function computeLibraryCounts(data: OpenTubeData): LibraryCounts {
  const counts: LibraryCounts = {
    all: 0,
    newTotal: 0,
    unwatchedQueue: 0,
    watching: 0,
    watched: 0,
    watchLater: 0,
    newByChannel: {},
    unwatchedByChannel: {},
    totalByChannel: {},
    newByCollection: {},
    unwatchedByCollection: {},
  };

  for (const chId of Object.keys(data.channels)) {
    counts.newByChannel[chId] = 0;
    counts.unwatchedByChannel[chId] = 0;
    counts.totalByChannel[chId] = 0;
  }

  for (const colId of Object.keys(data.collections)) {
    counts.newByCollection[colId] = 0;
    counts.unwatchedByCollection[colId] = 0;
  }

  for (const video of Object.values(data.videos)) {
    counts.all += 1;
    counts.totalByChannel[video.channelId] =
      (counts.totalByChannel[video.channelId] ?? 0) + 1;

    const isNew = video.watchStatus === "new";
    const isUnwatched = isUnwatchedQueueStatus(video);

    if (isNew) {
      counts.newTotal += 1;
      counts.newByChannel[video.channelId] =
        (counts.newByChannel[video.channelId] ?? 0) + 1;
    }
    if (isUnwatched) {
      counts.unwatchedQueue += 1;
      counts.unwatchedByChannel[video.channelId] =
        (counts.unwatchedByChannel[video.channelId] ?? 0) + 1;
    }
    if (video.watchStatus === "watching") {
      counts.watching += 1;
    }
    if (video.watchStatus === "watched") {
      counts.watched += 1;
    }
    if (video.watchLater) {
      counts.watchLater += 1;
    }

    for (const id of video.playlistIds ?? []) {
      counts.totalByChannel[id] = (counts.totalByChannel[id] ?? 0) + 1;
      if (isNew) counts.newByChannel[id] = (counts.newByChannel[id] ?? 0) + 1;
      if (isUnwatched) counts.unwatchedByChannel[id] = (counts.unwatchedByChannel[id] ?? 0) + 1;
    }
    // Roll up counts into the channel's collection and all ancestor collections
    const visited = new Set<string>();
    for (const source of [video.channelId,...(video.playlistIds ?? [])]) {
    let colId = data.channels[source]?.collectionId ?? null;
    while (colId && !visited.has(colId)) {
      visited.add(colId);
      if (isNew) {
        counts.newByCollection[colId] = (counts.newByCollection[colId] ?? 0) + 1;
      }
      if (isUnwatched) {
        counts.unwatchedByCollection[colId] =
          (counts.unwatchedByCollection[colId] ?? 0) + 1;
      }
      colId = data.collections[colId]?.parentId ?? null;
    }
    }
  }

  return counts;
}
