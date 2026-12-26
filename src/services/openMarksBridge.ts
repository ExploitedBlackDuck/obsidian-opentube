import { OpenTubeSettings, VideoItem } from "../types/models";
import { VaultFileAdapter } from "./noteService";
import { canonicalizeYouTubeVideoUrl } from "../security/urlValidator";
import {
  markdownLiteral, checkedPath,
  sanitizeFilename,
  toObsidianTag,
  yamlQuote,
} from "../security/sanitizer";

export interface OpenMarksBookmarkInput {
  url: string;
  title: string;
  description?: string;
  tags: string[];
  source: "youtube";
  channel: string;
  collection?: string;
  videoId: string;
  publishedAt: string;
}

export interface OpenMarksPluginApi {
  findPath?(canonicalUrl: string): Promise<string | undefined>;
  hasUrl?(canonicalUrl: string): Promise<boolean> | boolean;
  listUrls?(): Promise<string[]> | string[];
  addBookmark?(bookmark: OpenMarksBookmarkInput): Promise<string | void> | string | void;
}

// OpenMarks 0.2.15 exposes its initialized store rather than an addBookmark API.
type StoreHost = {
  initialization?: Promise<void>;
  store?: {
    all(): { url: string; path: string }[];
    create(input: {url:string;title:string;description?:string;collection?:string;tags:string[]}): Promise<{path:string}>;
  };
  refresh?(): Promise<void>;
};

export function openMarksAdapter(candidate: unknown): OpenMarksPluginApi | undefined {
  if (!candidate) return;
  const host = candidate as StoreHost & OpenMarksPluginApi & {api?:OpenMarksPluginApi};
  if (typeof host.api?.addBookmark === "function") return host.api;
  if (typeof host.addBookmark === "function") return host;
  const store = host.store;
  if (typeof store?.all !== "function" || typeof store.create !== "function") return;
  return {
    async findPath(url) {
      await host.initialization;
      return store.all().find(item => canonicalizeYouTubeVideoUrl(item.url) === url)?.path;
    },
    async addBookmark({url,title,description,collection,tags}) {
      await host.initialization;
      const saved = await store.create({url,title,description,collection,tags});
      try { await host.refresh?.(); } catch { console.warn("OpenMarks saved the note but could not refresh its view."); }
      return saved.path;
    },
  };
}

export interface OpenMarksSaveResult {
  status: "saved" | "duplicate" | "disabled";
  ref?: string;
  message: string;
}

/**
 * Extracts all YouTube URLs found in a Markdown note (frontmatter or body)
 * and returns their canonical watch URLs for duplicate detection.
 */
export function extractCanonicalYouTubeUrls(markdown: string): Set<string> {
  const found = new Set<string>();
  const urlRegex = /https?:\/\/[^\s"'<>)\]]+/gi;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(markdown)) !== null) {
    const canonical = canonicalizeYouTubeVideoUrl(match[0]);
    if (canonical) {
      found.add(canonical);
    }
  }
  return found;
}

/**
 * Optional bridge for saving OpenTube video links into OpenMarks without duplicates.
 * Supports both a live OpenMarks plugin API (if installed) and a Markdown folder fallback.
 */
export class OpenMarksBridge {
  constructor(
    private readonly vault: VaultFileAdapter,
    private readonly getPluginApi?: () => OpenMarksPluginApi | undefined,
  ) {}

  private pending = new Map<string, Promise<OpenMarksSaveResult>>();

  async saveVideo(
    video: VideoItem,
    collectionPath: string | readonly string[],
    settings: OpenTubeSettings,
  ): Promise<OpenMarksSaveResult> {
    const key = JSON.stringify([video.id,settings.openMarksMode,settings.openMarksFolder,settings.openMarksEnabled]);
    const existing = this.pending.get(key);
    if (existing) return existing;
    const task = this.writeVideo(video,collectionPath,settings);
    this.pending.set(key,task);
    try { return await task; } finally { this.pending.delete(key); }
  }

  private async writeVideo(
    video: VideoItem,
    collectionInput: string | readonly string[],
    settings: OpenTubeSettings,
  ): Promise<OpenMarksSaveResult> {
    if (!settings.openMarksEnabled) {
      return {
        status: "disabled",
        message: "OpenMarks integration is disabled in OpenTube settings.",
      };
    }

    const canonicalUrl = canonicalizeYouTubeVideoUrl(video.url);
    if (!canonicalUrl) {
      throw new Error(`Cannot save invalid YouTube URL: ${video.url}`);
    }

    const collectionPaths = (typeof collectionInput === "string" ? [collectionInput] : collectionInput)
      .map((p) => p.trim())
      .filter(Boolean);
    const collectionPath = collectionPaths[0] ?? "";
    const tags = [
      toObsidianTag(settings.openMarksTag || "openmarks"),
      "youtube",
    ];
    for (const p of collectionPaths) {
      const colTag = toObsidianTag(p);
      if (colTag && !tags.includes(colTag)) {
        tags.push(colTag);
      }
    }

    const payload: OpenMarksBookmarkInput = {
      url: canonicalUrl,
      title: video.title,
      description: video.description.slice(0, 500),
      tags,
      source: "youtube",
      channel: video.channelTitle,
      collection: collectionPath || video.channelTitle,
      videoId: video.id,
      publishedAt: video.publishedAt,
    };

    // 1. Try live OpenMarks plugin API when mode is "auto" or "plugin-api"
    const pluginApi = this.getPluginApi?.();
    if (pluginApi && (settings.openMarksMode === "auto" || settings.openMarksMode === "plugin-api")) {
      const ref = await pluginApi.findPath?.(canonicalUrl);
      const duplicate = ref || await this.checkPluginDuplicate(pluginApi, canonicalUrl);
      if (duplicate) {
        return {
          status: "duplicate",
          ref,
          message: "This video is already saved in OpenMarks.",
        };
      }
      if (pluginApi.addBookmark) {
        const ref = await pluginApi.addBookmark(payload);
        return {
          status: "saved",
          ref: typeof ref === "string" ? ref : canonicalUrl,
          message: "Saved video link to OpenMarks.",
        };
      }
    }

    if (settings.openMarksMode === "plugin-api" && !pluginApi?.addBookmark) {
      return {
        status: "disabled",
        message: "OpenMarks plugin API not detected. Switch OpenMarks mode to Auto or Markdown Folder in Settings.",
      };
    }

    // 2. Markdown-folder storage mode (duplicate-checked across existing notes in folder)
    const folder = checkedPath(settings.openMarksFolder || "OpenMarks");
    await this.vault.ensureFolder(folder);

    const existingFiles = await this.vault.listMarkdownFiles(folder);
    for (const filePath of existingFiles) {
      try {
        const content = await this.vault.read(filePath);
        const existingUrls = extractCanonicalYouTubeUrls(content);
        if (existingUrls.has(canonicalUrl)) {
          return {
            status: "duplicate",
            ref: filePath,
            message: `Existing bookmark note (${filePath}).`,
          };
        }
      } catch {
        // Ignore unreadable file and continue scanning
      }
    }

    const safeTitle = sanitizeFilename(video.title, 75);
    let targetPath = `${folder}/${safeTitle} (${video.id}).md`;
    let suffix = 1;
    while (await this.vault.exists(targetPath)) {
      targetPath = `${folder}/${safeTitle} (${video.id})-${suffix}.md`;
      suffix += 1;
    }

    const savedAt = new Date().toISOString();
    const content = [
      "---",
      "type: bookmark",
      `title: ${yamlQuote(video.title)}`,
      `url: ${yamlQuote(canonicalUrl)}`,
      "source: youtube",
      `channel: ${yamlQuote(video.channelTitle)}`,
      `video_id: ${yamlQuote(video.id)}`,
      `published: ${new Date(video.publishedAt).toISOString().slice(0, 10)}`,
      `saved_at: ${yamlQuote(savedAt)}`,
      "tags:",
      ...tags.map((t) => `  - ${t}`),
      "---",
      "",
      `# ${markdownLiteral(video.title)}`,
      "",
      `- **URL**: [${canonicalUrl}](${canonicalUrl})`,
      `- **Channel**: ${markdownLiteral(video.channelTitle)}`,
      `- **Saved from**: OpenTube`,
      "",
    ].join("\n");

    await this.vault.create(targetPath, content);
    return {
      status: "saved",
      ref: targetPath,
      message: `Saved Markdown bookmark (${targetPath}).`,
    };
  }

  private async checkPluginDuplicate(
    api: OpenMarksPluginApi,
    canonicalUrl: string,
  ): Promise<boolean> {
    if (api.hasUrl) {
      if (await api.hasUrl(canonicalUrl)) return true;
    }
    if (api.listUrls) {
      const urls = await api.listUrls();
      for (const raw of urls) {
        if (canonicalizeYouTubeVideoUrl(raw) === canonicalUrl) {
          return true;
        }
      }
    }
    return false;
  }
}
