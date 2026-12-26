import { validFormat } from "../services/videoFormat";
import type { VideoQuery } from "../types/models";
import { sanitizeText } from "../security/sanitizer";

export type SavedSearch = { name: string; query: Required<Omit<VideoQuery,"now"|"includeNestedCollections"|"visibility">> };

export function normalizeSearch(raw: unknown): SavedSearch | null {
  if (!raw || typeof raw !== "object") return null;
  const { name, query: q } = raw as SavedSearch;
  if (typeof name !== "string" || !q || typeof q !== "object") return null;
  const label = sanitizeText(name, 80).trim();
  if (!label || typeof q.search !== "string" ||
      !["all","unwatched","watched","watch_later"].includes(q.sidebarSection) ||
      !["all","unwatched_queue","watch_later","hidden","new","watching","watched","unwatched"].includes(q.status) ||
      !["all","today","7d","30d","90d","year"].includes(q.dateRange) ||
      !["newest","oldest","channel","title"].includes(q.sortOrder) ||
      ![q.collectionId,q.channelId].every(id => id === null || (typeof id === "string" && id.length))) return null;
  const { sidebarSection, channelId, collectionId, status, dateRange, search, sortOrder } = q;
  return { name:label, query:{format:validFormat(q.format) ?? "all",sidebarSection,channelId,collectionId,status,dateRange,search,sortOrder} };
}

export function addSearch(list: SavedSearch[], raw: unknown): boolean {
  const entry = normalizeSearch(raw);
  if (!entry || list.some(s => s.name.toLowerCase() === entry.name.toLowerCase())) return false;
  list.push(entry);
  return true;
}
