import { checkedPath } from "../security/sanitizer";
import { canonicalizeYouTubeVideoUrl } from "../security/urlValidator";

export function bookmarkPath(ref?: string): ref is string {
  if (!ref) return false;
  try { return checkedPath(ref, ".md") === ref; } catch { return false; }
}

export function movedBookmark(ref: string | undefined, old: string, next?: string) {
  if (!bookmarkPath(ref) || !old || (ref !== old && !ref.startsWith(old + "/"))) return ref;
  if (!next) return null;
  const path = next + ref.slice(old.length);
  return bookmarkPath(path) ? path : null;
}

// A duplicate URL may have been found in an ordinary note. A path alone is never proof.
export function matchesBookmark(path: string, folder: string, id: string, fields: unknown): boolean {
  if (!bookmarkPath(path) || !fields || typeof fields !== "object") return false;
  const fm = fields as Record<string,unknown>;
  if (fm.type !== "bookmark" || typeof fm.url !== "string" ||
      canonicalizeYouTubeVideoUrl(fm.url) !== "https://www.youtube.com/watch?v=" + id) return false;
  if (path.startsWith("_openmarks/bookmarks/") && typeof fm.id === "string" && fm.id.length > 0) return true;
  return path.startsWith(folder + "/") && fm.source === "youtube" && fm.video_id === id;
}
