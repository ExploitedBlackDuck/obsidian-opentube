import { videoProperties } from "./videoProperties";
import { parseMoments } from "./moments";
import { TranscriptError } from "./transcriptError";
import { buildWatchUrl } from "../security/urlValidator";
import { App, TFile, TFolder, parseYaml, normalizePath } from "obsidian";
import { Channel, OpenTubeSettings, VideoItem } from "../types/models";
import {
  normalizeVaultPath,
  markdownLiteral, checkedPath,
  sanitizeFilename, sanitizeText,
  toObsidianTag,
  yamlQuote,
} from "../security/sanitizer";

export function timestampNote(id: string, input: string, text: string): string {
  const stamp = input.trim();
  if (!stamp) return text;
  if (!/^(?:\d{1,4}:[0-5]\d:[0-5]\d|\d{1,5}:[0-5]\d)$/.test(stamp)) {
    throw new Error("Enter a timestamp like 12:34 or 1:02:03.");
  }
  const seconds = stamp.split(":").reduce((n,part) => n * 60 + Number(part), 0);
  return `- [${stamp}](${buildWatchUrl(id)}&t=${seconds}s) ${text.trim().replace(/\n/g,"\n  ")}`.trimEnd();
}

function ownsVideo(raw:string,id:string) {
  const header=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)?.[1];
  if (!header) return false;
  try {
    const fields = videoProperties(parseYaml(header));
    if (fields?.type !== "youtube-video" || String(fields.video_id) !== id) return false;
  } catch { return false; }
  return  header.match(/^type:/gm)?.length===1 &&
    /^type:[ \t]*(?:youtube-video|"youtube-video"|'youtube-video')[ \t]*\r?$/m.test(header) &&
    header.match(/^video_id:/gm)?.length===1 &&
    /^video_id:[ \t]*["']?([\w-]+)["']?[ \t]*\r?$/m.exec(header)?.[1]===id;
}

export interface VaultFileAdapter {
  findVideoNote?(folder:string,id:string): string | undefined | Promise<string | undefined>;
  process(path: string, transform: (content: string) => string): Promise<void>;
  exists(path: string): Promise<boolean>;
  read(path: string, maxBytes?: number): Promise<string>;
  create(path: string, content: string): Promise<void>;
  modify(path: string, content: string): Promise<void>;
  ensureFolder(folderPath: string): Promise<void>;
  listMarkdownFiles(folderPath: string): Promise<string[]>;
}

/**
 * In-memory vault adapter for fast, deterministic unit & integration testing.
 */
export class MemoryVaultAdapter implements VaultFileAdapter {
  async process(path: string, transform: (content: string) => string): Promise<void> {
    const key = normalizeVaultPath(path);
    const content = this.files.get(key);
    if (content === undefined) throw new Error("Note is missing.");
    this.files.set(key, transform(content));
  }

  findVideoNote(folder:string,id:string) {
    let match: string | undefined;
    for (const [path,raw] of this.files) {
      if (path.slice(0,path.lastIndexOf("/"))===folder && ownsVideo(raw,id)) {
        if (match) throw Error("Multiple matching video notes.");
        match = path;
      }
    }
    return match;
  }
  readonly files = new Map<string, string>();
  readonly folders = new Set<string>();

  async exists(path: string): Promise<boolean> {
    return this.files.has(normalizeVaultPath(path));
  }

  async read(path: string): Promise<string> {
    const key = normalizeVaultPath(path);
    const content = this.files.get(key);
    if (content === undefined) {
      throw new Error(`File not found: ${key}`);
    }
    return content;
  }

  async create(path: string, content: string): Promise<void> {
    const key = normalizeVaultPath(path);
    if (this.files.has(key)) {
      throw new Error(`File already exists: ${key}`);
    }
    this.files.set(key, content);
  }

  async modify(path: string, content: string): Promise<void> {
    const key = normalizeVaultPath(path);
    if (!this.files.has(key)) {
      throw new Error(`File not found: ${key}`);
    }
    this.files.set(key, content);
  }

  async ensureFolder(folderPath: string): Promise<void> {
    const clean = normalizeVaultPath(folderPath);
    if (!clean) return;
    const parts = clean.split("/");
    let accum = "";
    for (const part of parts) {
      accum = accum ? `${accum}/${part}` : part;
      this.folders.add(accum);
    }
  }

  async listMarkdownFiles(folderPath: string): Promise<string[]> {
    const prefix = normalizeVaultPath(folderPath);
    const result: string[] = [];
    for (const key of this.files.keys()) {
      if (!key.endsWith(".md")) continue;
      if (!prefix || key === prefix || key.startsWith(`${prefix}/`)) {
        result.push(key);
      }
    }
    return result.sort();
  }
}

/**
 * Obsidian Vault adapter implementing VaultFileAdapter safely via Vault API.
 */
export class ObsidianVaultAdapter implements VaultFileAdapter {
  constructor(private readonly app: App) {}

  async findVideoNote(folder:string,id:string) {
    const dir=this.app.vault.getAbstractFileByPath(folder);
    if (!(dir instanceof TFolder)) return;
    let match: string | undefined;
    for (const file of dir.children) {
      if (!(file instanceof TFile) || file.extension!=="md") continue;
      const cache=this.app.metadataCache?.getFileCache(file);
      if (cache && String(cache.frontmatter?.video_id)!==id) continue;
      if (!ownsVideo(await this.read(file.path,2*1024*1024),id)) continue;
      if (match) throw Error("Multiple matching video notes.");
      match = file.path;
    }
    return match;
  }

  async process(path: string, transform: (content: string) => string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (!(file instanceof TFile) || file.extension !== "md") throw new Error("Expected a Markdown video note.");
    await this.app.vault.process(file, transform);
  }

  async exists(path: string): Promise<boolean> {
    const norm = normalizePath(normalizeVaultPath(path));
    return this.app.vault.getAbstractFileByPath(norm) !== null;
  }

  async read(path: string, maxBytes?: number): Promise<string> {
    const norm = normalizePath(normalizeVaultPath(path));
    const file = this.app.vault.getAbstractFileByPath(norm);
    if (!(file instanceof TFile)) {
      throw new Error(`File not found: ${norm}`);
    }
    if (maxBytes !== undefined && file.stat?.size > maxBytes) throw new Error("File exceeds the read limit.");
    return this.app.vault.read(file);
  }

  async create(path: string, content: string): Promise<void> {
    const norm = normalizePath(normalizeVaultPath(path));
    await this.app.vault.create(norm, content);
  }

  async modify(path: string, content: string): Promise<void> {
    const norm = normalizePath(normalizeVaultPath(path));
    const file = this.app.vault.getAbstractFileByPath(norm);
    if (!(file instanceof TFile)) {
      throw new Error(`File not found: ${norm}`);
    }
    await this.app.vault.modify(file, content);
  }

  async ensureFolder(folderPath: string): Promise<void> {
    const clean = normalizeVaultPath(folderPath);
    if (!clean) return;
    const parts = clean.split("/");
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const norm = normalizePath(current);
      if (!this.app.vault.getAbstractFileByPath(norm)) {
        try {
          await this.app.vault.createFolder(norm);
        } catch {
          // Folder may already exist on disk
        }
      }
    }
  }

  async listMarkdownFiles(folderPath: string): Promise<string[]> {
    const prefix = normalizeVaultPath(folderPath);
    if (!prefix) return [];
    const folder = this.app.vault.getAbstractFileByPath(prefix);
    if (!(folder instanceof TFolder)) return [];
    const pending = [...folder.children];
    const paths: string[] = [];
    while (pending.length) {
      const entry = pending.pop();
      if (entry instanceof TFolder) {
        for (const child of entry.children) pending.push(child);
      } else if (entry instanceof TFile && entry.extension.toLowerCase() === "md") {
        paths.push(entry.path);
      }
    }
    return paths.sort();
  }
}

const MANAGED_FRONTMATTER_KEYS = new Set([
  "type",
  "video_id",
  "title",
  "channel",
  "channel_id",
  "url",
  "thumbnail",
  "published",
  "published_at",
  "opentube_course",
  "opentube_playlist_id",
  "opentube_imported_at",
  "status",
  "watch_later",
  "collection",
  "collections",
  "tags",
]);

function normalizeCollectionPaths(input: string | readonly string[]): string[] {
  const raw = typeof input === "string" ? [input] : input;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function formatIsoDate(isoTimestamp: string): string {
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) {
    return new Date().toISOString().slice(0, 10);
  }
  return new Date(parsed).toISOString().slice(0, 10);
}

/**
 * Generates Obsidian Bases-compatible YAML frontmatter lines for a video.
 * Uses native property types: text, date (YYYY-MM-DD), datetime (ISO 8601), checkbox (boolean), list (tags).
 */
export function buildManagedFrontmatterLines(
  video: VideoItem,
  collectionPath: string | readonly string[],
  includeThumbnail = true,
): string[] {
  const paths = normalizeCollectionPaths(collectionPath);
  const primaryPath = paths[0] ?? "";
  const tags = ["opentube", "youtube"];
  const seenTags = new Set<string>(tags);
  for (const p of paths) {
    const colTag = `opentube/${toObsidianTag(p)}`;
    if (!seenTags.has(colTag)) {
      seenTags.add(colTag);
      tags.push(colTag);
    }
  }

  const lines: string[] = [
    `type: youtube-video`,
    `video_id: ${yamlQuote(video.id)}`,
    `title: ${yamlQuote(video.title)}`,
    video.courseOrigin ? `opentube_course: ${yamlQuote(video.channelTitle)}` : `channel: ${yamlQuote(video.channelTitle)}`,
    video.courseOrigin ? `opentube_playlist_id: ${yamlQuote(video.courseOrigin)}` : `channel_id: ${yamlQuote(video.channelId)}`,
    `url: ${yamlQuote(video.url)}`,
  ];

  if (includeThumbnail && video.thumbnailUrl) {
    lines.push(`thumbnail: ${yamlQuote(video.thumbnailUrl)}`);
  }

  if (video.courseOrigin) {
    lines.push(`opentube_imported_at: ${yamlQuote(video.discoveredAt)}`);
  } else {
    lines.push(`published: ${formatIsoDate(video.publishedAt)}`);
    lines.push(`published_at: ${yamlQuote(video.publishedAt)}`);
  }
  lines.push(`status: ${video.watchStatus}`);
  lines.push(`watch_later: ${video.watchLater ? "true" : "false"}`);

  if (primaryPath) {
    lines.push(`collection: ${yamlQuote(primaryPath)}`);
  } else {
    lines.push(`collection: ""`);
  }
  if (paths.length > 1) {
    lines.push("collections:");
    for (const p of paths) {
      lines.push(`  - ${yamlQuote(p)}`);
    }
  }

  lines.push("tags:");
  for (const tag of tags) {
    lines.push(`  - ${tag}`);
  }

  return lines;
}

/**
 * Preserves any user-authored custom YAML frontmatter properties and 100% of the
 * Markdown body when updating OpenTube-managed frontmatter metadata.
 */
export function mergeNoteFrontmatterPreservingBody(
  existingMarkdown: string,
  managedLines: string[],
): string {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(existingMarkdown);
  if (!header) {
    if (existingMarkdown.startsWith("---")) throw Error("Incomplete note header.");
    return ["---", ...managedLines, "---", "", existingMarkdown].join("\n");
  }
  const eol = header[0].startsWith("---\r") ? "\r\n" : "\n";
  const existingFm = header[1].replace(/\r\n/g,"\n");
  const fields = videoProperties(parseYaml(existingFm));
  if (!fields) throw Error("Expected a mapping in the note header.");
  const tags = fields.tags ?? [];
  const collections: unknown[] = Array.isArray(fields.collections) ? fields.collections : [];
  const previous = [fields.collection, ...collections];
  const generated = new Set(previous.filter(Boolean).map(name => "opentube/" + toObsidianTag(String(name))));
  const next = [...managedLines];
  const managedTags = videoProperties(parseYaml(next.join("\n")))?.tags;
  const seen = new Set<unknown>(Array.isArray(managedTags) ? managedTags : []);
  for (const tag of Array.isArray(tags) ? tags : [tags]) {
    if (typeof tag !== "string") throw Error("Expected text tags in video note.");
    if (!generated.has(tag) && !seen.has(tag)) {
      next.push("  - " + yamlQuote(tag));
      seen.add(tag);
    }
  }

  // Parse top-level YAML blocks in existing frontmatter to preserve user-defined keys
  const customBlocks: string[] = [];
  let managed = false;
  for (const line of existingFm.split("\n")) {
    if (/^[^\s#]/.test(line) && !/^-(?:\s|$)/.test(line)) {
      const key = /^([A-Za-z0-9_-]+)\s*:/.exec(line)?.[1];
      managed = !!key && MANAGED_FRONTMATTER_KEYS.has(key);
    }
    if (!managed || /^#/.test(line)) customBlocks.push(line);
  }
  const merged = [...next, ...customBlocks].join(eol);
  parseYaml(merged);
  return "---" + eol + merged + eol + "---" + header[0].slice(header[0].lastIndexOf("---")+3)
    + existingMarkdown.slice(header[0].length);
}

export function buildInitialVideoNoteBody(
  video: VideoItem,
  settings: OpenTubeSettings,
  personalNotes = "",
): string {
  const pubDate = formatIsoDate(video.publishedAt);
  const lines: string[] = [
    `# ${markdownLiteral(video.title)}`,
    "",
    `- **${video.courseOrigin ? "Course" : "Channel"}**: ${markdownLiteral(video.channelTitle)}`,
    `- **${video.courseOrigin ? "Imported" : "Published"}**: ${pubDate}`,
    `- **Watch on YouTube**: [Open video](${video.url})`,
    "",
  ];

  if (settings.includeDescriptionInNote && video.description) {
    lines.push("## Video Description", "");
    const quotedDesc = video.description
      .split("\n")
      .map((line) => `> ${markdownLiteral(line)}`)
      .join("\n");
    lines.push(quotedDesc, "");
  }

  lines.push("## Personal Notes", "");
  if (personalNotes.trim()) {
    lines.push(personalNotes.trim(), "");
  } else {
    lines.push("<!-- Write your notes below. OpenTube preserves everything in this document body on metadata updates. -->", "");
  }

  return lines.join("\n");
}

/**
 * Generates an Obsidian Bases (.base) definition compatible with OpenTube video notes.
 */
export function buildOpenTubeBasesYaml(notesFolder: string): string {
  const folder = normalizeVaultPath(notesFolder) || "OpenTube/Videos";
  return [
    "filters:",
    "  and:",
    '    - file.hasTag("opentube")',
    `    - file.inFolder("${folder}")`,
    '    - type == "youtube-video"',
    "properties:",
    "  note.title:",
    '    displayName: "Title"',
    "  note.channel:",
    '    displayName: "Channel"',
    "  note.published:",
    '    displayName: "Published"',
    "  note.status:",
    '    displayName: "Status"',
    "  note.watch_later:",
    '    displayName: "Watch Later"',
    "  note.collection:",
    '    displayName: "Collection"',
    "  note.url:",
    '    displayName: "YouTube URL"',
    "views:",
    "  - type: table",
    '    name: "Unwatched Queue"',
    "    filters:",
    "      and:",
    '        - status != "watched"',
    "    order:",
    "      - note.published",
    "      - note.title",
    "      - note.channel",
    "      - note.status",
    "      - note.watch_later",
    "      - note.collection",
    "      - note.url",
    "  - type: table",
    '    name: "Watch Later"',
    "    filters:",
    "      and:",
    "        - watch_later == true",
    "    order:",
    "      - note.published",
    "      - note.title",
    "      - note.channel",
    "      - note.status",
    "      - note.url",
    "  - type: table",
    '    name: "Watched History"',
    "    filters:",
    "      and:",
    '        - status == "watched"',
    "    order:",
    "      - note.published",
    "      - note.title",
    "      - note.channel",
    "      - note.collection",
    "      - note.url",
    "  - type: table",
    '    name: "All Videos"',
    "    order:",
    "      - note.published",
    "      - note.title",
    "      - note.channel",
    "      - note.status",
    "      - note.watch_later",
    "      - note.collection",
    "      - note.url",
    "",
  ].join("\n");
}

export class NoteService {
  constructor(private readonly vault: VaultFileAdapter) {}

  private readonly recent = new Map<string,string>();

  private async locate(id:string,settings:OpenTubeSettings,title="") {
    const fallback=this.directPath(id,settings);
    if (await this.vault.exists(fallback)) return fallback;
    const folder=fallback.slice(0,fallback.lastIndexOf("/"));
    const cached=this.recent.get(fallback);
    const existing=cached && await this.vault.exists(cached) ? cached : await this.vault.findVideoNote?.(folder,id);
    if (existing && ownsVideo(await this.vault.read(existing,2*1024*1024),id)) return existing;
    if (!settings.titleOnly || !title.trim()) return fallback;
    const name=sanitizeFilename(title,75).replace(/[\uD800-\uDBFF]$/,"");
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) || /^YouTube - [\w-]{11}$/i.test(name)) return fallback;
    const candidate=checkedPath(folder+"/"+name+".md",".md");
    const folded=candidate.normalize("NFC").toLowerCase();
    if (!await this.vault.exists(candidate) && (await this.vault.listMarkdownFiles(folder))
        .some(p=>p.normalize("NFC").toLowerCase()===folded)) return fallback;
    if (await this.vault.exists(candidate)) {
      if (!ownsVideo(await this.vault.read(candidate,2*1024*1024),id)) return fallback;
    }
    return candidate;
  }

  async savedBody(id:string,settings:OpenTubeSettings,video?:VideoItem) {
    const path=video ? await this.videoPath(video,settings) : await this.locate(id,settings);
    if (!await this.vault.exists(path)) return "";
    const raw=await this.vault.read(path,2*1024*1024);
    parseMoments(raw,id);
    return raw.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,"").trim();
  }

  private directPath(id:string, settings:OpenTubeSettings) {
    if (id !== id.trim()) throw Error("Invalid video ID.");
    buildWatchUrl(id);
    const folder = normalizeVaultPath(settings.notesFolder) || "OpenTube/Videos";
    return checkedPath(folder + "/YouTube - " + id + ".md", ".md");
  }

  // A pasted link has no verified channel or publication date. Keep those
  // properties absent until a subscription supplies real metadata.
  async saveDirectNote(id:string,title:string,settings:OpenTubeSettings,entry="",rejectDuplicate=false) {
    const path = await this.locate(id,settings,title);
    if (await this.vault.exists(path)) {
      const append = (existing:string) => {
        if (!ownsVideo(existing,id))
          throw Error("This file doesn’t match the video. No changes were made.");
        if (rejectDuplicate && entry.trim() && existing.replace(/\r\n/g,"\n").includes(entry.trim()))
          throw new TranscriptError("trDuplicate");
        return entry.trim() ? existing + "\n\n" + entry.trim() + "\n" : existing;
      };
      if (entry.trim()) await this.vault.process(path,append);
      else append(await this.vault.read(path));
    } else {
      const label = sanitizeText(title,300) || "YouTube video " + id;
      const url = buildWatchUrl(id);
      await this.vault.ensureFolder(path.slice(0,path.lastIndexOf("/")));
      await this.vault.create(path,[
        "---","type: youtube-video","video_id: " + yamlQuote(id),"title: " + yamlQuote(label),
        "url: " + yamlQuote(url),"tags: [opentube, youtube]","---","",
        "# " + markdownLiteral(label),"","[Watch on YouTube](" + url + ")","","## Notes","",entry.trim(),""
      ].join("\n"));
    }
    this.recent.set(this.directPath(id,settings),path);
    return path;
  }

  resolveNotePath(video: VideoItem, settings: OpenTubeSettings): string {
    if (video.notePath) {
      return checkedPath(video.notePath, ".md");
    }
    const folder = normalizeVaultPath(settings.notesFolder) || "OpenTube/Videos";
    const pubDate = formatIsoDate(video.publishedAt);
    const safeTitle = sanitizeFilename(video.title, 75);
    const filename = `${pubDate} - ${safeTitle} (${video.id}).md`;
    return `${folder}/${filename}`;
  }

  private async linkedPath(path:string,id:string) {
    if (await this.vault.exists(path)) return path;
    const match=await this.vault.findVideoNote?.(path.slice(0,Math.max(0,path.lastIndexOf("/"))),id);
    if (!match) throw Error("Linked note missing");
    return checkedPath(match,".md");
  }

  private async videoPath(video:VideoItem, settings:OpenTubeSettings) {
    const path=checkedPath(this.resolveNotePath(video,settings),".md");
    if (video.notePath) return this.linkedPath(path,video.id);
    if (await this.vault.exists(path)) return path;
    const direct=await this.locate(video.id,settings,video.title);
    return settings.titleOnly || await this.vault.exists(direct) ? direct : path;
  }

  async hasDraftEntry(id:string, entry:string, settings:OpenTubeSettings, video?:VideoItem) {
    const target=entry.replace(/\r\n?/g,"\n").trim();
    if (!target) return false;
    const path=video ? await this.videoPath(video,settings) : await this.locate(id,settings);
    if (!await this.vault.exists(path)) return false;
    const raw=(await this.vault.read(path,2*1024*1024)).replace(/\r\n?/g,"\n");
    const header=/^---\n([\s\S]*?)\n---(?:\n|$)/.exec(raw);
    const ids=header?.[1].match(/^video_id:.*$/gm);
    if (!header || ids?.length!==1 || /^video_id:[ \t]*["']?([\w-]+)["']?[ \t]*$/.exec(ids[0])?.[1]!==id)
      throw Error("The note doesn't match this video.");
    return ("\n"+raw.slice(header[0].length)+"\n").includes("\n"+target+"\n");
  }

  async savedMoments(id:string,settings:OpenTubeSettings,video?:VideoItem) {
    const path=video ? await this.videoPath(video,settings) : await this.locate(id,settings);
    if (!await this.vault.exists(path)) return [];
    const note=await this.vault.read(path,2*1024*1024);
    return parseMoments(note,id);
  }

  // Only update the two owned properties in an existing, matching video note.
  async syncWatchFields(video: VideoItem): Promise<void> {
    if (!video.notePath) return;
    const path = await this.linkedPath(checkedPath(video.notePath, ".md"),video.id);
    await this.vault.process(path, content => {
      const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
      if (!header || !ownsVideo(content,video.id))
        throw new Error("Linked note identity mismatch");
      let updated = header[0];
      for (const [key, value] of [["status", video.watchStatus], ["watch_later", String(video.watchLater)]]) {
        const field = new RegExp("^(" + key + ":[ \\t]*)(?:[\"']?[\\w-]+[\"']?)([ \\t]*(?:#.*)?)$", "gm");
        if (updated.match(field)?.length !== 1) throw new Error("Missing or ambiguous watch property");
        updated = updated.replace(field, (_, prefix, suffix) => prefix + value + suffix);
      }
      return updated + content.slice(header[0].length);
    });
  }

  async createOrUpdateVideoNote(
    video: VideoItem,
    _channel: Channel | undefined,
    collectionPath: string | readonly string[],
    settings: OpenTubeSettings,
    personalNotes = "",
    rejectDuplicate = false,
  ): Promise<{ path: string; created: boolean }> {
    const targetPath = await this.videoPath(video,settings);
    const folder = targetPath.includes("/")
      ? targetPath.slice(0, targetPath.lastIndexOf("/"))
      : "";
    if (folder) {
      await this.vault.ensureFolder(folder);
    }

    const managedLines = buildManagedFrontmatterLines(
      video,
      collectionPath,
      settings.loadRemoteThumbnails,
    );

    if (await this.vault.exists(targetPath)) {
      const merge = (existing:string) => {
        if (!ownsVideo(existing,video.id)) throw new Error("This note doesn’t match the selected video. No changes were made.");
        if (rejectDuplicate && personalNotes && existing.replace(/\r\n/g,"\n").includes(personalNotes.trim()))
          throw new TranscriptError("trDuplicate");
        const updated = mergeNoteFrontmatterPreservingBody(existing, managedLines);
        return personalNotes.trim() ? updated + "\n\n" + personalNotes.trim() + "\n" : updated;
      };
      // Avoid an editor refresh when Open / Sync has nothing to write.
      if (!personalNotes.trim()) {
        const before=await this.vault.read(targetPath);
        if (merge(before)===before) return {path:targetPath,created:false};
      }
      await this.vault.process(targetPath,merge);
      return { path: targetPath, created: false };
    }

    const body = buildInitialVideoNoteBody(video, settings, personalNotes);
    const content = `---\n${managedLines.join("\n")}\n---\n\n${body}`;
    await this.vault.create(targetPath, content);
    this.recent.set(this.directPath(video.id,settings),targetPath);
    return { path: targetPath, created: true };
  }

  async ensureBasesFile(settings: OpenTubeSettings): Promise<{ path: string; created: boolean }> {
    const targetPath = checkedPath(settings.basesFilePath, ".base");
    const folder = targetPath.includes("/")
      ? targetPath.slice(0, targetPath.lastIndexOf("/"))
      : "";
    if (folder) {
      await this.vault.ensureFolder(folder);
    }

    const yaml = buildOpenTubeBasesYaml(settings.notesFolder);
    if (await this.vault.exists(targetPath)) {
      // A user may have customized the existing Base. Never replace it.
      return { path: targetPath, created: false };
    }

    await this.vault.create(targetPath, yaml);
    return { path: targetPath, created: true };
  }
}
