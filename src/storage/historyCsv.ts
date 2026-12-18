import { records } from "./subscriptionsCsv";
import { Channel, ParsedFeedEntry } from "../types/models";
import { sanitizeText } from "../security/sanitizer";
import { buildWatchUrl, isValidVideoId } from "../security/urlValidator";
import { parseDuration, validFormat } from "../services/videoFormat";

export function historyRows(raw: string, channel: Channel): ParsedFeedEntry[] {
  if (raw.length > 2_000_000) throw Error("CSV exceeds 2 million characters.");
  const stream = records(raw);
  const header = stream.next();
  if (header.done || !/^video_id,title,published(?:,format(?:,duration)?)?$/.test(header.value.join(",")))
    throw Error("Expected video_id,title,published,format,duration");
  const out: ParsedFeedEntry[] = [];
  for (const row of stream) {
    if (out.length >= 5000) throw Error("Import up to 5,000 rows at once.");
    const [videoId, name, date, kind, time] = row;
    const title = sanitizeText(name);
    const format = validFormat(kind);
    const durationSeconds = time ? parseDuration(time) : undefined;
    if (row.length < 3 || row.length > header.value.length || !videoId || !isValidVideoId(videoId) ||
        !title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10) !== date || (kind && !format) || (time && !durationSeconds))
      throw Error("Check CSV row " + (out.length+2) + ". No rows imported.");
    out.push({videoId,title,channelId:channel.id,channelTitle:channel.title,url:buildWatchUrl(videoId),
      publishedAt:new Date(date).toISOString(),description:"",format,durationSeconds});
  }
  if (!out.length) throw Error("Add video rows below the header.");
  return out;
}
