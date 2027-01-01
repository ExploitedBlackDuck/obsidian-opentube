import { canonicalizeYouTubeVideoUrl } from "../security/urlValidator";

interface Section {
  seconds: number;
  end?: number;
  text: string;
}

function timestamp(value: string): number | undefined {
  if (!/^(?:\d{1,4}:[0-5]\d:[0-5]\d|\d{1,5}:[0-5]\d)$/.test(value)) return;
  const seconds = value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return seconds <= 31536000 ? seconds : undefined;
}

function timedHeading(title: string): Section | undefined {
  const match = /\(([\d:]+)(?:[ \t]*[-–—][ \t]*([\d:]+))?\)$/.exec(title);
  if (!match) return;
  const text = title.slice(0, match.index).trim();
  const seconds = timestamp(match[1]);
  if (!text || seconds === undefined) return;
  const section: Section = { text, seconds };
  if (match[2]) {
    const end = timestamp(match[2]);
    if (end === undefined || end <= seconds) return;
    section.end = end;
  }
  return section;
}

export interface ClippedTranscript {
  sections?: Section[];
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
  const sections: Section[] = [];
  let inCallout = false;
  let quotedFence: string | undefined;
  let transcriptLevel = 0;
  let fence: string | undefined;
  const body = markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
  for (const line of body.split(/\r?\n/)) {
    const quote = /^ {0,3}>[ \t]?(.*)$/.exec(line);
    if (!quote) {
      inCallout = false;
      quotedFence = undefined;
    }
    // Top-level fences also hide quoted examples. Quoted fences end with their block.
    if (quote && fence) continue;
    const content = quote ? quote[1] : line;
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(content)?.[1];
    const active = quote ? quotedFence : fence;
    if (active || marker) {
      const closes = active && marker && marker[0] === active[0] &&
        marker.length >= active.length && content.trim() === marker;
      const next = closes ? undefined : active ?? marker;
      if (quote) quotedFence = next;
      else fence = next;
      continue;
    }
    if (quote) {
      if (/^\[!/.test(content)) {
        inCallout = /^\[!note\][+-]?[ \t]+Transcript\s*$/i.test(content);
        continue;
      }
      if (!inCallout) continue;
    } else {
      const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
      if (heading) {
        const level = heading[1].length;
        const title = heading[2].replace(/[ \t]+#+$/, "");
        if (level <= transcriptLevel) transcriptLevel = 0;
        if (!transcriptLevel && /^transcript$/i.test(title)) transcriptLevel = level;
        const section = timedHeading(title);
        if (section) {
          const previous = sections[sections.length - 1];
          if (previous && previous.end === undefined && section.seconds > previous.seconds) {
            previous.end = section.seconds;
          }
          sections.push(section);
          if (sections.length + cues.length > maxCues) return;
        }
        continue;
      }
      if (!transcriptLevel) continue;
    }
    const cue = /^\*\*([\d:]+)\*\*[ \t]+·[ \t]+(.+)$/.exec(content);
    if (!cue) continue;
    const seconds = timestamp(cue[1]);
    if (seconds === undefined) continue;
    cues.push({ seconds, text: cue[2] });
    if (sections.length + cues.length > maxCues) return;
  }
  if (!cues.length && !sections.length) return;
  return {
    id, title: typeof fields.title === "string" && fields.title.trim() || fallbackTitle,
    cues, ...(sections.length ? { sections } : {}),
  };
}
