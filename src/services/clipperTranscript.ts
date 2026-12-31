import { canonicalizeYouTubeVideoUrl } from "../security/urlValidator";

export interface ClippedTranscript {
  id: string;
  title: string;
  cues: { seconds: number; text: string }[];
}

export const clipperNoteSizeLimit = 1_000_000;
const maxCues = 5000;

export function readClippedTranscript(
  markdown: string, fields: Record<string, unknown>, fallbackTitle: string,
): ClippedTranscript | undefined {
  if (markdown.length > clipperNoteSizeLimit || fields.type === "youtube-video") return;
  const sources = [fields.source, fields.url].filter((source): source is string => typeof source === "string");
  if (!sources.length) return;
  const urls = sources.map(source => canonicalizeYouTubeVideoUrl(source));
  const url = urls[0];
  if (!url || urls.some(other => other !== url)) return;

  const id = new URL(url).searchParams.get("v");
  if (!id) return;
  const cues: ClippedTranscript["cues"] = [];
  let transcriptLevel = 0;
  let fence: string | undefined;
  const body = markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
  for (const line of body.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length &&
          line.trim() === marker) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (transcriptLevel && level <= transcriptLevel) break;
      if (!transcriptLevel && /^transcript(?:[ \t]+#+)?$/i.test(heading[2])) transcriptLevel = level;
      continue;
    }
    if (!transcriptLevel) continue;
    const cue = /^\*\*((?:\d{1,4}:[0-5]\d:[0-5]\d|\d{1,5}:[0-5]\d))\*\*[ \t]+·[ \t]+(.+)$/.exec(line);
    if (!cue) continue;
    const seconds = cue[1].split(":").reduce((time, part) => time * 60 + Number(part), 0);
    if (seconds > 31536000) continue;
    cues.push({ seconds, text: cue[2] });
    if (cues.length > maxCues) return;
  }
  if (!cues.length) return;
  return { id, title: typeof fields.title === "string" && fields.title.trim() || fallbackTitle, cues };
}
