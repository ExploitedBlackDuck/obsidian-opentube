import { Channel, ParsedFeedEntry } from "../types/models";
import { buildWatchUrl, isValidChannelId, isValidVideoId } from "../security/urlValidator";
import { sanitizeMultilineText, sanitizeText } from "../security/sanitizer";

interface Item {
  id?: string;
  snippet?: {title?: string; description?: string; videoOwnerChannelId?: string};
  contentDetails?: {relatedPlaylists?: {uploads?: string}; videoId?: string; videoPublishedAt?: string};
}

// One explicit user action, two Google requests. Never place the key in URLs or plugin data.
export async function loadUploads(channel: Channel, count: 30 | 50, key: string, signal: AbortSignal,
  transport: Window["fetch"], activity?: import("./activity").Activity): Promise<ParsedFeedEntry[]> {
  if (!key.trim() || !isValidChannelId(channel.id)) throw Error("Check the channel ID and API key.");
  async function get(resource: string, params: Record<string,string>): Promise<Item[]> {
    if (signal.aborted) throw Error("Import cancelled");
    activity?.record("api");
    const response = await transport("https://www.googleapis.com/youtube/v3/" + resource + "?" + new URLSearchParams(params).toString(), {
      headers: {"X-Goog-Api-Key": key.trim()}, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
    });
    if (!response.ok) throw Error("API request failed");
    const json: unknown = await response.json();
    if (!json || typeof json !== "object" || !("items" in json) || !Array.isArray(json.items)) throw Error("Invalid API response");
    return (json.items as unknown[]).filter((item): item is Item => !!item && typeof item === "object" && !Array.isArray(item));
  }
  const [owner] = await get("channels", {part:"contentDetails", id:channel.id});
  const playlistId = owner?.contentDetails?.relatedPlaylists?.uploads;
  if (owner?.id !== channel.id || !playlistId || !/^[\w-]{10,80}$/.test(playlistId)) throw Error("Missing uploads playlist");
  const items = await get("playlistItems", {part:"snippet,contentDetails", playlistId, maxResults:String(count)});
  const entries: ParsedFeedEntry[] = [];
  for (const item of items.slice(0, count)) {
    const id = item?.contentDetails?.videoId;
    const date = item?.contentDetails?.videoPublishedAt;
    const info = item?.snippet;
    if (typeof id !== "string" || !isValidVideoId(id) || typeof date !== "string" || !Number.isFinite(Date.parse(date)) ||
        info?.videoOwnerChannelId !== channel.id || typeof info.title !== "string") continue;
    entries.push({videoId:id, channelId:channel.id, channelTitle:channel.title, title:sanitizeText(info.title),
      url:buildWatchUrl(id), publishedAt:new Date(date).toISOString(),
      description: sanitizeMultilineText(typeof info.description === "string" ? info.description : "")});
  }
  return entries;
}
