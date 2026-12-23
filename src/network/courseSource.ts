import { isPlaylist, isValidVideoId, parseChannelInput } from "../security/urlValidator";
import { sanitizeText } from "../security/sanitizer";
import type { Activity } from "./activity";

interface Page {
  items?: {
    snippet?: { playlistId?: string; position?: number; title?: string; resourceId?: {videoId?: string} };
    status?: {privacyStatus?: string};
  }[];
  nextPageToken?: unknown;
  pageInfo?: {totalResults?: number};
}

// Keep this read-only until the entire ordered preview is ready. Never log request details.
export async function fetchCourseSource(input: string, key: string, signal: AbortSignal,
  transport: Window["fetch"], activity?: Activity) {
  const parsed = parseChannelInput(input);
  if (parsed.kind !== "channel_id" || !isPlaylist(parsed.channelId)) throw Error("Enter a public playlist URL.");
  const id = parsed.channelId;
  if (!key.trim()) throw Error("Enter an API key or use a local import.");
  const entries: {id: string | null; title: string; availability: string}[] = [];
  const tokens = new Set<string>();
  let total: number | undefined;
  let token = "";
  const incomplete = "The playlist is incomplete or changed during import. Try again.";
  do {
    if (signal.aborted) throw Error("Import cancelled.");
    const args = new URLSearchParams({playlistId:id, part:"snippet,status", maxResults:"50",
      fields:"nextPageToken,pageInfo(totalResults),items(snippet(playlistId,position,title,resourceId(videoId)),status(privacyStatus))"});
    if (token) args.set("pageToken",token);
    activity?.record("api");
    const response = await transport("https://www.googleapis.com/youtube/v3/playlistItems?" + args.toString(),
      {signal, credentials:"omit", cache:"no-store", redirect:"error", referrerPolicy:"no-referrer", headers:{"X-Goog-Api-Key":key.trim()}});
    if (!response.ok) throw Error("Unable to load the playlist. Check the key, quota and playlist visibility.");
    const page = await response.json() as Page;
    if (signal.aborted) throw Error("Import cancelled.");
    const count = page?.pageInfo?.totalResults;
    if (typeof count === "number" && count > 5000) throw Error("Import up to 5,000 lessons at a time.");
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1 ||
        (total !== undefined && count !== total) || !Array.isArray(page.items) ||
        !page.items.length || page.items.length > 50) throw Error(incomplete);
    total = count;
    for (const item of page.items) {
      const info = item?.snippet;
      if (info?.playlistId !== id || info.position !== entries.length || entries.length >= total) throw Error(incomplete);
      const video = info.resourceId?.videoId;
      const title = sanitizeText(typeof info.title === "string" ? info.title : "");
      const available = typeof video === "string" && isValidVideoId(video) &&
        item.status?.privacyStatus !== "private" && !/^(private|deleted) video$/i.test(title);
      entries.push({id:available ? video : null, title:title || (available ? video : "Unavailable lesson"),
        availability:available ? "public" : "private"});
    }
    const next = page.nextPageToken ?? "";
    if (typeof next !== "string" || next.length > 2048 || tokens.has(next) ||
        (!!next !== (entries.length < total)) || tokens.size >= 200) throw Error(incomplete);
    tokens.add(next);
    token = next;
  } while (token);
  return {id, title:id, entries};
}
