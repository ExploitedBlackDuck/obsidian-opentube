import {
  Channel,
  Collection,
  DATA_SCHEMA_VERSION,
  getChannelCollectionIds,
  OpenTubeData,
} from "../types/models";
import { generateId, normalizePersistedData, OpenTubeStore } from "./store";
import {
  buildChannelFeedUrl,
  buildChannelUrl,
  parseChannelInput,
} from "../security/urlValidator";
import { decodeXmlEntities, sanitizeText } from "../security/sanitizer";

export interface JsonExportPayload {
  format: "opentube-backup";
  schemaVersion: number;
  exportedAt: string;
  data: OpenTubeData;
}

export interface JsonImportResult {
  collectionsAdded: number;
  channelsAdded: number;
  videosAdded: number;
  videosSkippedDuplicate: number;
  coursesAdded?: number;
  coursesRestored?: number;
  notesRestored?: number;
}

export interface OpmlImportResult {
  collectionsAdded: number;
  channelsAdded: number;
  channelsSkippedDuplicate: number;
  invalidOutlinesSkipped: number;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/'/g, "&apos;");
}

/**
 * Exports the entire OpenTube library (collections, channels, videos, statuses, settings) as JSON.
 */
export function exportLibraryJson(
  data: OpenTubeData,
  options: { includeSettings?: boolean } = {},
): string {
  const cloned = structuredClone(data);
  if (options.includeSettings === false) {
    // Strip settings only if requested; normalizePersistedData restores defaults on import
    (cloned as Partial<OpenTubeData>).settings = undefined;
  }

  const payload: JsonExportPayload = {
    format: "opentube-backup",
    schemaVersion: DATA_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: cloned,
  };
  return JSON.stringify(payload, null, 2);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseBackup(raw: string): OpenTubeData {
  let root: unknown;
  try { root = JSON.parse(raw); }
  catch { throw new Error("Invalid JSON. Check that the backup is complete."); }
  if (!record(root) || root.schemaVersion !== DATA_SCHEMA_VERSION ||
      ("format" in root && root.format !== "opentube-backup")) {
    throw new Error("Unknown backup format or schema version.");
  }
  const data = root.format ? root.data : root;
  if (!record(data) || data.schemaVersion !== DATA_SCHEMA_VERSION) throw new Error("Missing or incompatible backup data.");
  for (const group of ["collections","channels","videos"]) {
    const rows = data[group];
    if (!record(rows)) throw new Error("Missing backup section: "+group);
    for (const [id,item] of Object.entries(rows)) {
      if (!record(item) || item.id !== id || !id.trim() || id in Object.prototype) throw new Error("Invalid record in "+group);
      if (group === "videos" && (!["new","unwatched","watching","watched"].includes(String(item.watchStatus)) ||
          typeof item.watchStatus !== "string" || typeof item.watchLater !== "boolean" ||
          (item.filterOverride !== undefined && item.filterOverride !== "keep" && item.filterOverride !== "hide"))) {
        throw new Error("Invalid viewing status.");
      }
      if (group === "channels") {
        if (item.collectionIds !== undefined && (!Array.isArray(item.collectionIds) || item.collectionIds.some(c => typeof c !== "string"))) {
          throw new Error("Invalid channel collections.");
        }
        for (const key of ["includeTerms", "excludeTerms"] as const) {
          if (item[key] !== undefined && (!Array.isArray(item[key]) || (item[key] as unknown[]).some(t => typeof t !== "string"))) {
            throw new Error("Invalid channel filter terms.");
          }
        }
      }
    }
  }
  const normalized = normalizePersistedData(data);
  for (const group of ["collections","channels","videos"] as const) {
    const rows = data[group] as Record<string,unknown>;
    if (Object.keys(rows).length !== Object.keys(normalized[group]).length ||
        Object.keys(rows).some(id => !Object.prototype.hasOwnProperty.call(normalized[group],id))) {
      throw new Error("Invalid records in "+group+". Import stopped.");
    }
  }
  const rawVideos = data.videos as Record<string, Record<string, unknown>>;
  for (const [id, rawVid] of Object.entries(rawVideos)) {
    if (rawVid.notePath !== undefined && (typeof rawVid.notePath !== "string" ||
        (rawVid.notePath.trim() && normalized.videos[id]?.notePath !== rawVid.notePath.trim()))) {
      throw new Error("Invalid note path in videos. Import stopped.");
    }
  }
  if (data.courses !== undefined && (!record(data.courses) ||
      Object.keys(data.courses).length !== Object.keys(normalized.courses ?? {}).length)) {
    throw Error("Invalid course data. Import stopped.");
  }
  if (data.savedSearches !== undefined && (!Array.isArray(data.savedSearches) ||
      data.savedSearches.length !== normalized.savedSearches.length)) throw new Error("Invalid saved searches.");
  return normalized;
}

export class StaleBackupPreview extends Error {
  constructor() { super("Viewing status changed. Preview the backup again."); }
}

export interface BackupPreviewCounts {
  channels: number;
  videos: number;
  conflicts: number;
  channelConflicts?: number;
  filterConflicts?: number;
  membershipConflicts?: number;
  courses?: number;
  courseOrders?: number;
  notes?: number;
}

export function previewBackup(store: OpenTubeStore, raw: string): BackupPreviewCounts {
  return reviewBackup(store,raw).counts;
}

export function reviewBackup(store: OpenTubeStore, raw: string) {
  const data = parseBackup(raw);
  const incomingChannelIds = Object.keys(data.channels);
  const videos = Object.values(data.videos);
  const existing = videos.filter(v => store.getVideo(v.id));
  const localCollections = store.listCollections();
  const reviewedLocalCollections = new Map(
    localCollections.map(c => [c.id, JSON.stringify({ name: c.name, parentId: c.parentId })]),
  );
  const collectionIdMap = new Map<string, string>();
  const orderedCollections = Object.values(data.collections);
  const remaining = [...orderedCollections];
  let guard = 0;
  while (remaining.length > 0 && guard < orderedCollections.length + 2) {
    guard += 1;
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      const col = remaining[i];
      if (col.parentId && !collectionIdMap.has(col.parentId) && data.collections[col.parentId]) {
        continue;
      }
      const mappedParent = col.parentId ? (collectionIdMap.get(col.parentId) ?? null) : null;
      const existingMatch = localCollections.find(
        c =>
          c.id === col.id ||
          (!mappedParent?.startsWith("new:") &&
            c.name.toLowerCase() === col.name.toLowerCase() &&
            c.parentId === mappedParent),
      );
      collectionIdMap.set(col.id, existingMatch ? existingMatch.id : `new:${col.id}`);
      remaining.splice(i, 1);
    }
  }

  let channelConflicts = 0;
  let filterConflicts = 0;
  let membershipConflicts = 0;
  for (const ch of Object.values(data.channels)) {
    const localCh = store.getChannel(ch.id);
    if (!localCh) continue;
    const mappedIncomingColIds: string[] = [];
    const seenCols = new Set<string>();
    for (const cid of getChannelCollectionIds(ch, data.collections)) {
      const mapped = collectionIdMap.get(cid);
      if (mapped && !seenCols.has(mapped)) {
        seenCols.add(mapped);
        mappedIncomingColIds.push(mapped);
      }
    }
    const localColIds = store.getChannelCollectionIds(ch.id);
    const hasMembershipConflict =
      JSON.stringify(localColIds) !== JSON.stringify(mappedIncomingColIds);
    const hasFilterConflict =
      JSON.stringify(localCh.includeTerms ?? []) !== JSON.stringify(ch.includeTerms ?? []) ||
      JSON.stringify(localCh.excludeTerms ?? []) !== JSON.stringify(ch.excludeTerms ?? []);
    if (hasFilterConflict) filterConflicts += 1;
    if (hasMembershipConflict) membershipConflicts += 1;
    if (hasFilterConflict || hasMembershipConflict) channelConflicts += 1;
  }

  // Compare individual entries (including note links, channels, filters, memberships, and courses), since aggregate counts can stay equal.
  const reviewedVideos = videos.map(({id}) => {
    const v = store.getVideo(id);
    return {
      id,
      present: Boolean(v),
      status: v?.watchStatus,
      later: v?.watchLater,
      added: v?.watchLaterAddedAt,
      updated: v?.statusUpdatedAt,
      notePath: v?.notePath,
      filterOverride: v?.filterOverride,
    };
  });
  const reviewedChannels = new Map(
    incomingChannelIds.map(id => [id, Boolean(store.getChannel(id))]),
  );
  const snapshotChannelSettings = (c: Channel) =>
    JSON.stringify({
      collectionIds: store.getChannelCollectionIds(c.id),
      includeTerms: c.includeTerms ?? [],
      excludeTerms: c.excludeTerms ?? [],
    });
  const reviewedLocalChannels = new Map(
    store.listChannels().map(c => [c.id, snapshotChannelSettings(c)]),
  );
  const localCourses = store.listCourses();
  const localCoursesById = new Map(localCourses.map(c => [c.id, c]));
  const reviewedCourses = new Map(
    localCourses.map(c => [c.id, JSON.stringify(c)]),
  );
  const reviewedLocalCourseVideos = new Map<
    string,
    { status?: string; later?: boolean; added?: string; updated?: string }
  >();
  for (const c of localCourses) {
    for (const entry of c.entries) {
      if (!entry.id || reviewedLocalCourseVideos.has(entry.id)) continue;
      const v = store.getVideo(entry.id);
      reviewedLocalCourseVideos.set(entry.id, {
        status: v?.watchStatus,
        later: v?.watchLater,
        added: v?.watchLaterAddedAt,
        updated: v?.statusUpdatedAt,
      });
    }
  }
  const reviewedAllLocalNotes = new Map(
    store.listVideos().map(v => [v.id, v.notePath]),
  );

  const incomingCourses = Object.values(data.courses ?? {});
  const courses = incomingCourses.filter(c => !localCoursesById.has(c.id)).length;
  const courseOrders = incomingCourses.filter(c => {
    const local = localCoursesById.get(c.id);
    return Boolean(local && JSON.stringify(local.entries) !== JSON.stringify(c.entries));
  }).length;
  const notes = existing.filter(v => !store.getVideo(v.id)!.notePath && Boolean(v.notePath)).length;

  const counts: BackupPreviewCounts = {
    channels: incomingChannelIds.filter(id => !store.getChannel(id)).length,
    videos: videos.length - existing.length,
    conflicts: existing.filter(v => {
      const current = store.getVideo(v.id)!;
      return (
        current.watchStatus !== v.watchStatus ||
        current.watchLater !== v.watchLater ||
        current.filterOverride !== v.filterOverride
      );
    }).length,
    ...(channelConflicts > 0 ? { channelConflicts } : {}),
    ...(filterConflicts > 0 ? { filterConflicts } : {}),
    ...(membershipConflicts > 0 ? { membershipConflicts } : {}),
    ...(courses > 0 ? { courses } : {}),
    ...(courseOrders > 0 ? { courseOrders } : {}),
    ...(notes > 0 ? { notes } : {}),
  };

  return {
    counts,
    channelConflicts,
    filterConflicts,
    membershipConflicts,
    courses,
    courseOrders,
    notes,
    validate: () => {
      for (const row of reviewedVideos) {
        const v = store.getVideo(row.id);
        if (
          Boolean(v) !== row.present ||
          row.status !== v?.watchStatus ||
          row.later !== v?.watchLater ||
          row.added !== v?.watchLaterAddedAt ||
          row.updated !== v?.statusUpdatedAt ||
          row.notePath !== v?.notePath ||
          row.filterOverride !== v?.filterOverride
        ) {
          throw new StaleBackupPreview();
        }
      }
      for (const [vidId, snap] of reviewedLocalCourseVideos) {
        const v = store.getVideo(vidId);
        if (
          snap.status !== v?.watchStatus ||
          snap.later !== v?.watchLater ||
          snap.added !== v?.watchLaterAddedAt ||
          snap.updated !== v?.statusUpdatedAt
        ) {
          throw new StaleBackupPreview();
        }
      }
      for (const [chId, existed] of reviewedChannels) {
        if (Boolean(store.getChannel(chId)) !== existed) {
          throw new StaleBackupPreview();
        }
      }
      const currentCollections = store.listCollections();
      if (
        currentCollections.length !== reviewedLocalCollections.size ||
        currentCollections.some(
          c =>
            reviewedLocalCollections.get(c.id) !==
            JSON.stringify({ name: c.name, parentId: c.parentId }),
        )
      ) {
        throw new StaleBackupPreview();
      }
      const currentChannels = store.listChannels();
      if (
        currentChannels.length !== reviewedLocalChannels.size ||
        currentChannels.some(c => reviewedLocalChannels.get(c.id) !== snapshotChannelSettings(c))
      ) {
        throw new StaleBackupPreview();
      }
      const currentCourses = store.listCourses();
      if (
        currentCourses.length !== reviewedCourses.size ||
        currentCourses.some(c => reviewedCourses.get(c.id) !== JSON.stringify(c))
      ) {
        throw new StaleBackupPreview();
      }
      const currentVideos = store.listVideos();
      if (
        currentVideos.length !== reviewedAllLocalNotes.size ||
        currentVideos.some(
          v => !reviewedAllLocalNotes.has(v.id) || reviewedAllLocalNotes.get(v.id) !== v.notePath,
        )
      ) {
        throw new StaleBackupPreview();
      }
    },
  };
}

/**
 * Safely imports an OpenTube JSON backup into the store without duplicating channels/videos
 * and preserving existing local watch status, channel settings, and course orders by default.
 */
export async function importLibraryJson(
  store: OpenTubeStore,
  rawJson: string,
  options: {
    overwriteExistingStatus?: boolean;
    restoreCourseOrder?: boolean;
    restoreChannelSettings?: boolean;
    importSettings?: boolean;
    validatePreview?: () => void;
  } = {},
): Promise<JsonImportResult> {
  const normalized = parseBackup(rawJson);
  for (const channel of Object.values(normalized.channels)) {
    if (channel.cachedFeed) {
      delete channel.cachedFeed.etag;
      delete channel.cachedFeed.lastModified;
    }
  }
  if (!store.getSettings().loadRemoteThumbnails && !options.importSettings) {
    for (const video of Object.values(normalized.videos)) delete video.thumbnailUrl;
  }
  return store.mergeImportedData(normalized, {
    validatePreview: options.validatePreview,
    overwriteExistingStatus: options.overwriteExistingStatus ?? false,
    restoreCourseOrder: options.restoreCourseOrder ?? false,
    restoreChannelSettings: options.restoreChannelSettings ?? false,
    importSettings: options.importSettings ?? false,
  });
}

/**
 * Exports all subscriptions and nested collections as standard OPML 2.0 XML.
 */
export function exportSubscriptionsOpml(data: OpenTubeData): string {
  const collections = Object.values(data.collections);
  const channels = Object.values(data.channels);

  const renderChannel = (ch: Channel, indent: string): string => {
    const title = escapeXmlAttr(ch.title);
    const xmlUrl = escapeXmlAttr(buildChannelFeedUrl(ch.id, ch.excludeShorts));
    const htmlUrl = escapeXmlAttr(buildChannelUrl(ch.id));
    return `${indent}<outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlUrl}" htmlUrl="${htmlUrl}" />`;
  };

  const renderCollection = (col: Collection, indent: string): string => {
    const title = escapeXmlAttr(col.name);
    const childCols = collections
      .filter((c) => c.parentId === col.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    const childChannels = channels
      .filter((ch) => getChannelCollectionIds(ch, data.collections).includes(col.id))
      .sort((a, b) => a.title.localeCompare(b.title));

    const lines: string[] = [];
    lines.push(`${indent}<outline text="${title}" title="${title}">`);
    for (const childCol of childCols) {
      lines.push(renderCollection(childCol, `${indent}  `));
    }
    for (const ch of childChannels) {
      lines.push(renderChannel(ch, `${indent}  `));
    }
    lines.push(`${indent}</outline>`);
    return lines.join("\n");
  };

  const rootCols = collections
    .filter((c) => c.parentId === null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const uncategorized = channels
    .filter((ch) => getChannelCollectionIds(ch, data.collections).length === 0)
    .sort((a, b) => a.title.localeCompare(b.title));

  const bodyLines: string[] = [];
  for (const col of rootCols) {
    bodyLines.push(renderCollection(col, "    "));
  }
  for (const ch of uncategorized) {
    bodyLines.push(renderChannel(ch, "    "));
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>OpenTube Subscriptions</title>",
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    "  </head>",
    "  <body>",
    ...bodyLines,
    "  </body>",
    "</opml>",
    "",
  ].join("\n");
}

function parseOpmlAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attrString)) !== null) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? "";
    attrs[key] = decodeXmlEntities(rawVal);
  }
  return attrs;
}

// Plan the entire import locally before any store mutation or save.
export function previewSubscriptionsOpml(store: OpenTubeStore, opmlXml: string) {
  if (opmlXml.length > 8_000_000) throw Error("OPML exceeds the parsing limit.");
  const cleaned = opmlXml.replace(/<!--[\s\S]*?-->/g, "");
  if (!/<opml\b[^>]*>/i.test(cleaned) || !/<\/opml\s*>/i.test(cleaned)) {
    throw new Error("Expected a complete OPML document.");
  }
  const collections = new Map(store.listCollections().map(c => [c.id, c]));
  const channels = new Map<
    string,
    Pick<Channel, "id" | "title" | "excludeShorts" | "collectionId" | "collectionIds">
  >();
  let collectionsAdded = 0;
  let channelsAdded = 0;
  let channelsSkippedDuplicate = 0;
  let invalidOutlinesSkipped = 0;

  const tokenRegex = /<(\/?)outline\b([^>]*?)(\/?)>/gi;

  // Stack tracks active collection IDs for nested <outline> containers
  const collectionStack: Array<string | null> = [];
  let match: RegExpExecArray | null;

  const ensureCollection = (name: string, parentId: string | null): string => {
    const cleanName = sanitizeText(name, 100) || "Imported";
    const siblings = Array.from(collections.values()).filter(c => c.parentId === parentId);
    const existing = siblings.find(c => c.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) return existing.id;
    const id = generateId("col");
    collections.set(id, { id, name: cleanName, parentId, sortOrder: siblings.length,
      collapsed: false, createdAt: new Date().toISOString() });
    collectionsAdded++;
    return id;
  };

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const isClosing = match[1] === "/";
    const attrStr = match[2] ?? "";
    const isSelfClosing = match[3] === "/";

    if (isClosing) {
      if (!collectionStack.length) throw new Error("Unexpected closing OPML outline.");
      collectionStack.pop();
      continue;
    }

    if (collectionStack.length >= 64) throw Error("OPML nesting exceeds 64 levels.");
    const attrs = parseOpmlAttributes(attrStr);
    const xmlUrl = attrs.xmlurl?.trim();
    const htmlUrl = attrs.htmlurl?.trim();
    const label = sanitizeText(attrs.title || attrs.text || "", 160);
    const currentParentId =
      collectionStack.length > 0
        ? collectionStack[collectionStack.length - 1]
        : null;

    if (xmlUrl || htmlUrl) {
      // Feed outline entry
      const candidates = [xmlUrl, htmlUrl].filter((u): u is string => Boolean(u));
      let imported = false;

      for (const candidate of candidates) {
        try {
          const parsed = parseChannelInput(candidate);
          if (parsed.kind === "channel_id") {
            const seenEntry = channels.get(parsed.channelId);
            if (seenEntry || store.getChannel(parsed.channelId)) {
              if (seenEntry && currentParentId && !(seenEntry.collectionIds ?? []).includes(currentParentId)) {
                const nextIds = [...(seenEntry.collectionIds ?? []), currentParentId];
                seenEntry.collectionIds = nextIds;
                seenEntry.collectionId = nextIds[0] ?? null;
              }
              channelsSkippedDuplicate += 1;
              imported = true;
              break;
            }
            const excludeShorts = Boolean(
              parsed.feedUrl && parsed.feedUrl.includes("playlist_id=UULF"),
            );
            const collectionIds = currentParentId ? [currentParentId] : [];
            channels.set(parsed.channelId, {
              id: parsed.channelId,
              title: label || parsed.channelId,
              excludeShorts,
              collectionId: currentParentId,
              collectionIds,
            });
            channelsAdded++;
            imported = true;
            break;
          }
        } catch {
          // Try next candidate
        }
      }

      if (!imported) {
        invalidOutlinesSkipped += 1;
      }

      if (!isSelfClosing) {
        // Non-self-closing feed outline (e.g. <outline xmlUrl="..."></outline>)
        collectionStack.push(currentParentId);
      }
    } else if (!isSelfClosing) {
      // Folder / collection outline
      const colId = label
        ? ensureCollection(label, currentParentId)
        : currentParentId;
      collectionStack.push(colId);
    }
  }

  if (collectionStack.length) throw new Error("Unclosed OPML outline.");
  const result: OpmlImportResult = {
    collectionsAdded, channelsAdded, channelsSkippedDuplicate, invalidOutlinesSkipped,
  };
  return { result, channels, collections };
}

export async function importSubscriptionsOpml(
  store: OpenTubeStore, opmlXml: string,
): Promise<OpmlImportResult> {
  const { result, channels, collections } = previewSubscriptionsOpml(store, opmlXml);
  if (!result.channelsAdded && !result.collectionsAdded) return result;
  const incoming = normalizePersistedData({
    channels: Object.fromEntries(channels), collections: Object.fromEntries(collections),
  });
  const saved = await store.mergeImportedData(incoming);
  return { ...result, channelsAdded: saved.channelsAdded, collectionsAdded: saved.collectionsAdded };
}
