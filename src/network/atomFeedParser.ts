import { ChannelId, ParsedAtomFeed, ParsedFeedEntry } from "../types/models";
import {
  buildChannelUrl,
  buildFallbackThumbnailUrl,
  buildWatchUrl,
  isValidChannelId, isPlaylist,
  isValidVideoId,
  validateThumbnailUrl,
} from "../security/urlValidator";
import {
  sanitizeMultilineText,
  sanitizeText,
} from "../security/sanitizer";

export class AtomParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AtomParseError";
  }
}

export interface AtomParseOptions {
  fallbackChannelId?: ChannelId;
  fallbackChannelTitle?: string;
  /** Respects Settings.loadRemoteThumbnails: when false, no ytimg URLs are emitted. */
  includeThumbnails?: boolean;
}

export interface AtomParseResult {
  feed: ParsedAtomFeed;
  duplicateEntriesSkipped: number;
  invalidEntriesSkipped: number;
}

function unwrapCdata(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

function extractFirstTagText(xml: string, tagName: string): string | undefined {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(
    `<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,
    "i",
  );
  const match = xml.match(regex);
  if (!match) return undefined;
  return unwrapCdata(match[1]);
}

function extractAttribute(tagOpening: string, attrName: string): string | undefined {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = tagOpening.match(regex);
  return match ? (match[1] ?? match[2]) : undefined;
}

function extractTagAttributes(xml: string, tagName: string): string[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`<${escaped}\\b([^>]*)/?>`, "gi");
  const matches: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(xml)) !== null) {
    matches.push(m[1] ?? "");
  }
  return matches;
}

function normalizeIsoTimestamp(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = sanitizeText(raw, 64);
  const parsed = Date.parse(cleaned);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return new Date(parsed).toISOString();
}

/**
 * Pure, script-safe YouTube Atom 1.0 XML feed parser.
 * Never evaluates XML entities externally, never executes scripts, validates every
 * video ID and thumbnail URL, respects thumbnail privacy toggle, and deduplicates
 * entries within a single feed payload.
 */
export function parseYouTubeAtomFeed(
  xmlText: string,
  options: AtomParseOptions = {},
): AtomParseResult {
  if (!xmlText || typeof xmlText !== "string") {
    throw new AtomParseError("Empty feed response.");
  }

  if (xmlText.length > 4_000_000) throw new AtomParseError("Feed exceeds the parsing limit.");
  const trimmed = xmlText.trim();
  if (!/<feed\b/i.test(trimmed) || !/<\/feed>/i.test(trimmed)) {
    throw new AtomParseError("Response is not a valid Atom <feed> document.");
  }

  const includeThumbnails = options.includeThumbnails ?? true;
  const fallbackChannelId = options.fallbackChannelId;
  const fallbackChannelTitle = options.fallbackChannelTitle;

  const withoutComments = trimmed.replace(/<!--[\s\S]*?-->/g, "");

  const firstEntryIdx = withoutComments.search(/<entry\b/i);
  const headerXml =
    firstEntryIdx === -1 ? withoutComments : withoutComments.slice(0, firstEntryIdx);

  const rawFeedChannelId = extractFirstTagText(headerXml, "yt:channelId")?.trim();
  const playlist = fallbackChannelId && isPlaylist(fallbackChannelId) ? fallbackChannelId : undefined;
  if (!playlist && fallbackChannelId && (extractFirstTagText(headerXml,"yt:playlistId") ||
      extractFirstTagText(headerXml,"id")?.trim().startsWith("yt:playlist:"))) {
    const expected = "UULF" + fallbackChannelId.slice(2);
    const declared = extractFirstTagText(headerXml,"yt:playlistId")?.trim()
      ?? extractFirstTagText(headerXml,"id")?.trim().replace(/^yt:playlist:/,"");
    if (declared !== expected) throw new AtomParseError("Unexpected playlist in channel feed.");
  }
  if (playlist) {
    const declared = extractFirstTagText(headerXml,"yt:playlistId")?.trim()
      ?? extractFirstTagText(headerXml,"id")?.trim().replace(/^yt:playlist:/,"");
    if (declared !== playlist) throw new AtomParseError("Feed playlist does not match the subscription.");
  }
  const feedChannelId = playlist ? playlist :
    rawFeedChannelId && isValidChannelId(rawFeedChannelId)
      ? rawFeedChannelId
      : fallbackChannelId && isValidChannelId(fallbackChannelId)
        ? fallbackChannelId
        : undefined;

  if (fallbackChannelId && feedChannelId && fallbackChannelId !== feedChannelId) {
    throw new AtomParseError("Feed channel does not match the subscription.");
  }

  const authorBlock = extractFirstTagText(headerXml, "author") ?? "";
  const rawFeedTitle =
    extractFirstTagText(headerXml, "title") ??
    extractFirstTagText(authorBlock, "name") ??
    fallbackChannelTitle;
  const feedChannelTitle = sanitizeText(rawFeedTitle, 160) || fallbackChannelTitle;

  const entries: ParsedFeedEntry[] = [];
  const seenVideoIds = new Set<string>();
  let duplicateEntriesSkipped = 0;
  let invalidEntriesSkipped = 0;

  const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let entryMatch: RegExpExecArray | null;
  const fallbackNow = new Date().toISOString();

  while ((entryMatch = entryRegex.exec(withoutComments)) !== null) {
    const entryXml = entryMatch[1];

    let candidateVideoId = extractFirstTagText(entryXml, "yt:videoId")?.trim();
    if (!candidateVideoId) {
      const atomId = extractFirstTagText(entryXml, "id")?.trim() ?? "";
      const idMatch = atomId.match(/yt:video:([A-Za-z0-9_-]{11})$/);
      if (idMatch) {
        candidateVideoId = idMatch[1];
      }
    }

    if (!candidateVideoId || !isValidVideoId(candidateVideoId)) {
      invalidEntriesSkipped += 1;
      continue;
    }

    if (seenVideoIds.has(candidateVideoId)) {
      duplicateEntriesSkipped += 1;
      continue;
    }
    seenVideoIds.add(candidateVideoId);

    const rawEntryChannelId = extractFirstTagText(entryXml, "yt:channelId")?.trim();
    const channelId =
      rawEntryChannelId && isValidChannelId(rawEntryChannelId)
        ? rawEntryChannelId
        : feedChannelId;

    if (!channelId || !isValidChannelId(channelId) || (!playlist && feedChannelId && channelId !== feedChannelId)) {
      invalidEntriesSkipped += 1;
      continue;
    }

    const entryAuthorBlock = extractFirstTagText(entryXml, "author") ?? "";
    const channelTitle =
      sanitizeText(extractFirstTagText(entryAuthorBlock, "name"), 160) ||
      feedChannelTitle ||
      channelId;

    const mediaGroupXml = extractFirstTagText(entryXml, "media:group") ?? entryXml;
    const rawTitle =
      extractFirstTagText(entryXml, "title") ??
      extractFirstTagText(mediaGroupXml, "media:title") ??
      "Untitled Video";
    const title = sanitizeText(rawTitle, 240) || "Untitled Video";

    const rawDescription =
      extractFirstTagText(mediaGroupXml, "media:description") ?? "";
    const description = sanitizeMultilineText(rawDescription, 4000);

    const publishedAt = normalizeIsoTimestamp(
      extractFirstTagText(entryXml, "published"),
      fallbackNow,
    );
    const rawUpdated = extractFirstTagText(entryXml, "updated");
    const updatedAt = rawUpdated
      ? normalizeIsoTimestamp(rawUpdated, publishedAt)
      : undefined;

    let thumbnailUrl: string | undefined;
    if (includeThumbnails) {
      const thumbAttrs = extractTagAttributes(mediaGroupXml, "media:thumbnail");
      for (const attrs of thumbAttrs) {
        const urlAttr = extractAttribute(attrs, "url");
        const validatedThumb = validateThumbnailUrl(urlAttr, candidateVideoId);
        if (validatedThumb) {
          thumbnailUrl = validatedThumb;
          break;
        }
      }
      if (!thumbnailUrl) {
        thumbnailUrl = buildFallbackThumbnailUrl(candidateVideoId);
      }
    }

    const duration = extractTagAttributes(mediaGroupXml, "media:content")
      .map(attrs => Number(extractAttribute(attrs,"duration"))).find(n => Number.isSafeInteger(n) && n > 0 && n <= 31536000);
    const short = extractTagAttributes(entryXml, "link").some(attrs =>
      extractAttribute(attrs, "href")?.split(/[?#]/)[0].endsWith("/shorts/" + candidateVideoId));
    let viewCount: number | undefined;
    const statsAttrs = extractTagAttributes(mediaGroupXml, "media:statistics");
    for (const attrs of statsAttrs) {
      const viewsStr = extractAttribute(attrs, "views");
      if (viewsStr && /^\d+$/.test(viewsStr)) {
        const parsed = Number.parseInt(viewsStr, 10);
        if (Number.isSafeInteger(parsed) && parsed >= 0) {
          viewCount = parsed;
          break;
        }
      }
    }

    entries.push({
      videoId: candidateVideoId,
      channelId,
      channelTitle,
      title,
      url: buildWatchUrl(candidateVideoId),
      thumbnailUrl,
      description,
      publishedAt,
      updatedAt,
      durationSeconds: duration,
      format: short ? "short" : undefined,
      viewCount,
    });
  }

  return {
    feed: {
      channelId: feedChannelId,
      channelTitle: feedChannelTitle,
      channelUrl: feedChannelId ? buildChannelUrl(feedChannelId) : undefined,
      entries,
    },
    duplicateEntriesSkipped,
    invalidEntriesSkipped,
  };
}
