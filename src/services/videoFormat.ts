import type { VideoItem } from "../types/models";

export type Format = "video" | "short" | "live";
export function validFormat(value: unknown): Format | undefined {
  return value === "video" || value === "short" || value === "live" ? value : undefined;
}
export function formatOf(video: Pick<VideoItem,"format"|"title"|"description">): Format {
  if (video.format) return video.format;
  if (/(?:^|\s)#shorts?\b/i.test(video.title + " " + video.description)) return "short";
  if (/^(?:\[live\]|live\s*[:|]|🔴\s*live\b)|\b(?:livestream|live stream|streamed live)\b/i.test(video.title)) return "live";
  return "video";
}
export function validDuration(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 31536000 ? value : undefined;
}
export function parseDuration(raw: string): number | undefined {
  if (!/^(?:\d{1,8}|\d{1,5}:[0-5]\d|\d{1,4}:[0-5]\d:[0-5]\d)$/.test(raw.trim())) return;
  return validDuration(raw.trim().split(":").reduce((sum,part) => sum*60 + Number(part),0));
}
export function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  return (h ? h + ":" + String(m).padStart(2,"0") : String(m)) + ":" + String(seconds%60).padStart(2,"0");
}
