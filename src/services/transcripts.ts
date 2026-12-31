import { TranscriptError } from "./transcriptError";
import { buildWatchUrl, canonicalizeYouTubeVideoUrl, isValidVideoId } from "../security/urlValidator";
import { checkedPath } from "../security/sanitizer";
import { clock } from "./videoFormat";
import type { VaultFileAdapter } from "./noteService";

export interface Cue { start: number | null; text: string }
const captionLabels = {
  translated: "> Automatic captions. Likely machine-translated based on the available tracks.",
  unknown: "> Automatic captions. Translation status unknown."
};
export interface Transcript { origin?: keyof typeof captionLabels; id: string; title: string; cues: Cue[] }
export const folder = "OpenTube/Transcripts";
export const maxInput = 2_000_000;
export const maxMarkdown = 8 * 1024 * 1024;
const maxCues = 20000;
export const pageSize = 50;

export function videoId(input: string): string {
  const value = input.trim();
  if (isValidVideoId(value)) return value;
  const url = canonicalizeYouTubeVideoUrl(value);
  if (!url) throw new TranscriptError("trVideo");
  return new URL(url).searchParams.get("v")!;
}
export function pathFor(id: string): string {
  if (id !== id.trim()) throw new TranscriptError("trId");
  buildWatchUrl(id);
  return folder + "/" + id + ".md";
}
export function jump(id: string, start: number | null): string {
  const url = buildWatchUrl(id);
  return start === null ? url : url + "&t=" + start + "s";
}

function clean(raw: string): string {
  return raw.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").replace(/\s+/gu, " ").trim();
}
function seconds(raw: string): number {
  if (!/^(?:\d{1,4}:[0-5]\d:[0-5]\d|\d{1,5}:[0-5]\d)(?:[.,]\d{1,3})?$/.test(raw))
    throw new TranscriptError("trTime");
  return raw.replace(",", ".").split(":").reduce((n, part) => 60*n + Number(part), 0);
}
function subtitle(raw: string): string {
  return clean(raw.replace(/<v(?:\.[^ >]+)* ([^>\n]+)>/gi,"$1: ")
    .replace(/<\/?(?:c|b|i|u|v|lang|ruby|rt|font)(?:[. ][^>\n]*)?>|<(?:\d{1,4}:[0-5]\d:[0-5]\d|\d{1,5}:[0-5]\d)(?:[.,]\d{1,3})?>/gi,"")
    .replace(/&(?:lt|gt|amp|nbsp|quot|apos|#39|lrm|rlm);/gi, s => ({
      "&lt;":"<", "&gt;":">", "&amp;":"&", "&nbsp;":" ", "&quot;":'"', "&apos;":"'", "&#39;":"'", "&lrm;":"", "&rlm;":""}[s.toLowerCase()] ?? s)));
}
function limit(text: string, max: number) {
  if (text.length > max || new TextEncoder().encode(text).length > max)
    throw new TranscriptError("trLarge");
}

export function parseTranscript(input: string, filename = ""): Cue[] {
  limit(input, maxInput);
  if (input.includes("\0")) throw new TranscriptError("trUtf");
  const normalized = input.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  const raw = normalized.trim();
  const extMatch = /\.(srt|vtt)$/i.exec(filename.trim());
  const ext = extMatch ? extMatch[1].toLowerCase() : "";
  const cues: Cue[] = [];
  function add(start: number | null, text: string) {
    if (!text) return;
    if (cues.length >= maxCues) throw new TranscriptError("trLimit");
    if (text.length > 16000) throw new TranscriptError("trLong");
    cues.push({start: start === null ? null : Math.floor(start), text});
  }
  if (ext === "vtt" || (ext !== "srt" && /^WEBVTT/i.test(raw))) {
    const vttSource = normalized.replace(/^[ \t\n]+/, "");
    if (vttSource) {
      const lines = vttSource.split("\n");
      const firstLine = lines[0].trimEnd();
      if (!/^WEBVTT(?:[ \t][^\n]*)?$/.test(firstLine) || firstLine.includes("-->")) {
        throw new TranscriptError("trTiming");
      }
      let i = 1;
      while (i < lines.length && lines[i].trim() !== "") {
        if (lines[i].includes("-->") || !/^[ \t]*(?:Kind|Language|X-TIMESTAMP-MAP)[:=]/i.test(lines[i])) {
          throw new TranscriptError("trTiming");
        }
        i += 1;
      }
      let seenCue = false;
      while (i < lines.length) {
        while (i < lines.length && lines[i].trim() === "") i += 1;
        if (i >= lines.length) break;

        const head = lines[i].trim();
        if (/^NOTE(?:\s|$)/.test(head)) {
          i += 1;
          while (i < lines.length && lines[i].trim() !== "") i += 1;
          continue;
        }
        if (/^(?:STYLE|REGION)(?:\s|$)/.test(head)) {
          if (seenCue) throw new TranscriptError("trTiming");
          i += 1;
          while (i < lines.length && lines[i].trim() !== "") {
            if (lines[i].includes("-->")) throw new TranscriptError("trTiming");
            i += 1;
          }
          continue;
        }
        if (!seenCue && /^(?:Kind|Language|X-TIMESTAMP-MAP)[:=]/i.test(head) && !head.includes("-->")) {
          while (i < lines.length && lines[i].trim() !== "") {
            if (lines[i].includes("-->") || !/^[ \t]*(?:Kind|Language|X-TIMESTAMP-MAP)[:=]/i.test(lines[i])) {
              throw new TranscriptError("trTiming");
            }
            i += 1;
          }
          continue;
        }

        let timingLine: string;
        if (head.includes("-->")) {
          timingLine = head;
          i += 1;
        } else if (i + 1 < lines.length && lines[i + 1].includes("-->")) {
          timingLine = lines[i + 1].trim();
          i += 2;
        } else {
          throw new TranscriptError("trTiming");
        }

        const match = /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+(.*))?$/.exec(timingLine);
        if (!match || match[3]?.includes("-->")) throw new TranscriptError("trTiming");
        if (match[1].includes(",") || match[2].includes(",")) throw new TranscriptError("trTime");
        const start = seconds(match[1]);
        const end = seconds(match[2]);
        if (end <= start) throw new TranscriptError("trRange");
        seenCue = true;

        const payload: string[] = [];
        while (i < lines.length) {
          const cur = lines[i];
          if (cur === "") {
            i += 1;
            break;
          }
          if (cur.trim() === "") {
            let k = i + 1;
            while (k < lines.length && lines[k] !== "" && lines[k].trim() === "") k += 1;
            if (k >= lines.length || lines[k] === "") {
              i = k + 1;
              break;
            }
            const nextTrimmed = lines[k].trim();
            const startsNextBlock =
              nextTrimmed.includes("-->") ||
              /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(nextTrimmed) ||
              (k + 1 < lines.length && lines[k + 1].includes("-->"));
            if (startsNextBlock) {
              i = k;
              break;
            }
            // Consume the entire padding run once. Joining payload lines already adds spaces.
            i = k;
            continue;
          }
          if (cur.includes("-->")) {
            throw new TranscriptError("trTiming");
          }
          payload.push(cur);
          i += 1;
        }
        add(start, subtitle(payload.join(" ")));
      }
    }
  } else if (ext === "srt" || raw.includes("-->")) {
    if (!raw || /^WEBVTT/i.test(raw)) throw new TranscriptError("trTiming");
    for (const block of raw.split(/\n[ \t]*\n+/)) {
      const lines = block.split("\n").map(l => l.trim());
      const index = lines.findIndex(l => l.includes("-->"));
      const validIndex = ext === "srt"
        ? index === 1 && /^\d+$/.test(lines[0])
        : index === 0 || (index === 1 && /^\d+$/.test(lines[0]));
      if (!validIndex || lines.length <= index + 1 || lines.slice(index + 1).some(l => l.includes("-->"))) {
        throw new TranscriptError("trTiming");
      }
      const match = ext === "srt"
        ? /^(\S+)[ \t]+-->[ \t]+(\S+)$/.exec(lines[index])
        : /^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+(.*))?$/.exec(lines[index]);
      if (!match || match[3]?.includes("-->")) throw new TranscriptError("trTiming");
      if (ext === "srt" && (
        !/^\d{2,4}:[0-5]\d:[0-5]\d,\d{3}$/.test(match[1]) ||
        !/^\d{2,4}:[0-5]\d:[0-5]\d,\d{3}$/.test(match[2])
      )) {
        throw new TranscriptError("trTime");
      }
      const start = seconds(match[1]);
      const end = seconds(match[2]);
      if (end <= start) throw new TranscriptError("trRange");
      const text = subtitle(lines.slice(index + 1).join(" "));
      if (ext === "srt" && !text) throw new TranscriptError("trTiming");
      add(start, text);
    }
  } else {
    let start: number | null = null;
    let parts: string[] = [];
    const flush = () => { add(start, clean(parts.join(" "))); parts = []; };
    for (const line of raw.split("\n")) {
      const text = line.trim();
      const timed = /^\[?(\d{1,5}:\d\d(?::\d\d)?(?:[.,]\d{1,3})?)\]?(?:\s+|$)(.*)$/.exec(text);
      if (timed) {
        flush();
        start = seconds(timed[1]);
        if (timed[2]) parts.push(timed[2]);
      } else if (start === null) add(null, clean(text));
      else if (text) parts.push(text);
    }
    flush();
  }
  if (!cues.length) throw new TranscriptError("trUnreadable");
  return cues;
}

// The caption is text, never vault markup. Escape link, embed, tag and comment delimiters.
function literal(s: string): string {
  return clean(s).replace(/[&\\`*_[\]<>!|~$#%^{}]/gu, c => "&#"+c.charCodeAt(0)+";");
}
function unliteral(s: string): string {
  return clean(s.replace(/\\([\\`*_[\]<>!|~$#%^{}])/gu,"$1").replace(/&#(\d{1,3});/g, (_, n: string) => String.fromCharCode(Number(n))));
}
export function markdown(doc: Transcript): string {
  const url = buildWatchUrl(doc.id);
  if (!doc.cues.length) throw new TranscriptError("trEmpty");
  const lines = doc.cues.map(c => c.start === null ? "- " + literal(c.text) :
    "- [" + clock(c.start) + "](" + jump(doc.id,c.start) + ") " + literal(c.text));
  const md = ["# " + literal(clean(doc.title).slice(0,300) || doc.id), "", "[Source video](" + url + ")", ...(doc.origin ? [captionLabels[doc.origin]] : []), "", ...lines,""].join("\n");
  limit(md,maxMarkdown);
  return md;
}

export function readTranscript(path: string, md: string): Transcript {
  limit(md,maxMarkdown);
  const id = path.slice(folder.length + 1,-3);
  if (pathFor(id) !== path) throw new TranscriptError("trPath");
  const lines = md.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n")
    .replace(/^---\n[\s\S]*?\n---\n(?:\n)*/,"").split("\n");
  if (lines[0].length > 16000 || !lines[0].startsWith("# ") || lines[2] !== "[Source video](" + buildWatchUrl(id) + ")")
    throw new TranscriptError("trHeader");
  const cues: Cue[] = [];
  const origin = (["translated","unknown"] as const).find(key => captionLabels[key] === lines[3]);
  for (const line of lines.slice(origin ? 4 : 3)) {
    if (!line.trim()) continue;
    // Keep trailing personal notes out of search results and quoted captions.
    if (cues.length && !line.startsWith("- ")) break;
    if (!line.startsWith("- ") || cues.length >= maxCues) throw new TranscriptError("trRow");
    const match = /^- \[([\d:]+)\]\(([^)]+)\) (.+)$/.exec(line);
    const start = match ? seconds(match[1]) : null;
    // Reconstruct the destination from the file ID and displayed time even after a manual edit.
    if (match && !/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}&t=\d+s$/.test(match[2]))
      throw new TranscriptError("trLink");
    const text = unliteral(match ? match[3] : line.slice(2));
    if (text) cues.push({start,text});
  }
  if (!cues.length) throw new TranscriptError("trEmpty");
  return {id,...(origin ? {origin} : {}),title:unliteral(lines[0].slice(2)),cues};
}

export async function saveTranscript(vault: VaultFileAdapter, doc: Transcript) {
  const path = pathFor(doc.id);
  const md = markdown(doc);
  if (await vault.exists(path)) {
    if (await vault.read(path,maxMarkdown) === md) return false;
    throw new TranscriptError("trExists");
  }
  await vault.ensureFolder(folder);
  await vault.create(path,md);
  return true;
}

function fold(s: string) { return s.normalize("NFKC").toLowerCase().replace(/\s+/gu," ").trim(); }
export interface Hit { first: number; last: number }
export function matches(doc: Transcript, query: string): Hit[] {
  const needle = fold(query);
  if (!needle) return [];
  const starts: number[] = [];
  let length = 0;
  const text = doc.cues.map(c => {
    const part = fold(c.text);
    starts.push(length);
    length += part.length+1;
    return part;
  }).join(" ");
  const hits: Hit[] = [];
  let first = 0, last = 0;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i+needle.length)) {
    while (starts[first+1] <= i) first++;
    last = Math.max(first,last);
    while (starts[last+1] < i+needle.length) last++;
    const prev = hits[hits.length-1];
    if (prev?.first === first) prev.last = last;
    else hits.push({first,last});
  }
  return hits;
}

export function citationKey(raw: string, format: "pandoc" | "bare"): string {
  const key = raw.trim().replace(/^@/, "");
  if (!/^[\p{L}\p{N}_][\p{L}\p{N}_.:+-]{0,119}$/u.test(key)) {
    throw new TranscriptError("trCitation");
  }
  return format === "bare" ? "@" + key : "[@" + key + "]";
}

export interface QuoteOptions {
  title?: string;
  citekey?: string;
  citeFormat?: "pandoc" | "bare";
}

export function selectionStartSeconds(
  doc: Transcript,
  { first, last }: Hit,
  selection?: { from: number; to: number },
): number | null {
  const rows = doc.cues.slice(first, last + 1);
  if (!rows.length) return null;
  if (selection && selection.to > selection.from) {
    const text = rows.map((c) => c.text).join("\n");
    const part = text.slice(selection.from, selection.to);
    if (!part.trim()) return null;
    const firstNonWs = selection.from + part.search(/\S/);
    const lastNonWs = selection.from + part.trimEnd().length - 1;
    const startRow = text.slice(0, firstNonWs).split("\n").length - 1;
    const endRow = text.slice(0, Math.max(firstNonWs, lastNonWs)).split("\n").length - 1;
    for (let i = startRow; i <= endRow && i < rows.length; i += 1) {
      if (rows[i].start !== null) return rows[i].start;
    }
    return null;
  }
  for (const row of rows) {
    if (row.start !== null) return row.start;
  }
  return null;
}

export function quote(
  doc: Transcript,
  { first, last }: Hit,
  selection?: { from: number; to: number },
  options?: QuoteOptions,
): string {
  const rows = doc.cues.slice(first, last + 1);
  let text = rows.map((c) => c.text).join("\n");
  if (selection && selection.to > selection.from) {
    const part = text.slice(selection.from, selection.to);
    if (!part.trim()) throw new TranscriptError("trSelection");
    text = part.trim();
  }
  const start = selectionStartSeconds(doc, { first, last }, selection);
  const rawTitle = options?.title !== undefined ? options.title.trim() : doc.title.trim();
  const effectiveTitle =
    rawTitle && rawTitle !== doc.id ? rawTitle : "YouTube video " + doc.id;
  const rawCite = options?.citekey?.trim() ?? "";
  const citeSuffix = rawCite
    ? " " + citationKey(rawCite, options?.citeFormat ?? "pandoc")
    : "";
  const label = literal(effectiveTitle) + (start === null ? "" : " · " + clock(start));
  return (
    "> " +
    literal(text) +
    "\n>\n> [" +
    label +
    "](" +
    jump(doc.id, start) +
    ")" +
    citeSuffix
  );
}
export async function appendQuote(vault: VaultFileAdapter, path: string, passage: string, expectedHeader?:string) {
  checkedPath(path,".md");
  if (path.toLowerCase().startsWith(folder.toLowerCase()+"/")) throw new TranscriptError("trOutside");
  await vault.process(path, text => {
    if (expectedHeader && !text.replace(/\r\n/g,"\n").startsWith(expectedHeader)) throw new TranscriptError("trExisting");
    if (text.replace(/\r\n/g,"\n").includes(passage)) throw new TranscriptError("trDuplicate");
    return text + (text ? "\n\n" : "") + passage + "\n";
  });
}

export interface Result extends Hit { id: string; title: string; cue: Cue; snippet: string }
export async function searchTranscripts(vault: VaultFileAdapter, query: string, offset = 0,
  current = () => true, onlyId?: string, allowedIds?: ReadonlySet<string>) {
  const results: Result[] = [];
  let total = 0, videos = 0, skipped = 0;
  let paths = onlyId ? [pathFor(onlyId)] : await vault.listMarkdownFiles(folder);
  if (!current() || allowedIds?.size === 0) return {results,total,videos,skipped};
  if (allowedIds && !onlyId) {
    // The set preserves first lesson order. Skip unavailable and unsaved captions.
    const saved = new Set(paths);
    paths = [];
    for (const id of allowedIds) {
      if (!isValidVideoId(id)) continue;
      const path = pathFor(id);
      if (saved.has(path)) paths.push(path);
    }
  }
  for (const path of paths) {
    if (!current()) break;
    if (!/^[A-Za-z0-9_-]{11}\.md$/.test(path.slice(folder.length+1))) continue;
    if (allowedIds && !allowedIds.has(path.slice(folder.length+1,-3))) continue;
    let doc: Transcript;
    try {
      doc = readTranscript(path,await vault.read(path,maxMarkdown));
    } catch { skipped++; continue; }
    if (!current()) break;
    const hits = query.trim() ? matches(doc,query) : [{first:0,last:0}];
    if (!hits.length) continue;
    videos++;
    for (const {first,last} of hits) {
      if (total++ < offset || results.length >= pageSize) continue;
      const cue = doc.cues[first];
      const snippet = doc.cues.slice(first,last+1).map(c=>c.text).join(" ");
      results.push({id:doc.id,title:doc.title,first,last,cue,snippet});
    }
  }
  return {results,total,videos,skipped};
}
