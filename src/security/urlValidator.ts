import { CanonicalUrl, ChannelId, VideoId } from "../types/models";

export const YOUTUBE_CHANNEL_ID_REGEX = /^UC[A-Za-z0-9_-]{22}$/;
export const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
export const YOUTUBE_HANDLE_REGEX = /^@[A-Za-z0-9._-]{3,30}$/;
export const YOUTUBE_LONGFORM_PLAYLIST_ID_REGEX = /^UULF[A-Za-z0-9_-]{22}$/;

/** Strictly allowlisted host for outbound HTTP fetches (ARCHITECTURE.md §5.1). */
export const ALLOWED_FETCH_HOSTS = new Set(["www.youtube.com"]);

/** Hosts accepted in user-pasted channel URLs and canonicalized to www.youtube.com before fetch. */
export const ACCEPTED_INPUT_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
]);

/** Hosts accepted when canonicalizing YouTube video watch links (e.g., OpenMarks deduplication). */
export const ALLOWED_WATCH_LINK_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
]);

/** Strictly allowlisted YouTube image CDN hosts for optional thumbnail loading (ARCHITECTURE.md §5.1). */
export const ALLOWED_THUMBNAIL_HOSTS = new Set([
  "i.ytimg.com",
  "i1.ytimg.com",
  "i2.ytimg.com",
  "i3.ytimg.com",
  "i4.ytimg.com",
]);

export type ParsedChannelInput =
  | { kind: "channel_id"; channelId: ChannelId; feedUrl?: CanonicalUrl }
  | { kind: "handle"; handle: string; lookupUrl: CanonicalUrl }
  | { kind: "legacy_path"; pathType: "c" | "user"; slug: string; lookupUrl: CanonicalUrl };

export class UrlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UrlValidationError";
  }
}

// Only standard public user playlists. Never infer a mix, Watch Later or history.
export function isPlaylist(id: string): boolean {
  return /^PL(?:[a-zA-Z0-9_-]{32}|[A-Fa-f0-9]{16})$/.test(id);
}

export function isSubscription(id: string): boolean {
  return isValidChannelId(id) || isPlaylist(id);
}

export function isValidChannelId(value: string): boolean {
  return YOUTUBE_CHANNEL_ID_REGEX.test(value.trim());
}

export function isValidVideoId(value: string): boolean {
  return YOUTUBE_VIDEO_ID_REGEX.test(value.trim());
}

export function isValidHandle(value: string): boolean {
  return YOUTUBE_HANDLE_REGEX.test(value.trim());
}

function assertValidChannelId(channelId: string): ChannelId {
  const id = channelId.trim();
  if (!isValidChannelId(id)) {
    throw new UrlValidationError(`Invalid YouTube channel ID: ${channelId}`);
  }
  return id;
}

function assertValidVideoId(videoId: string): VideoId {
  const id = videoId.trim();
  if (!isValidVideoId(id)) {
    throw new UrlValidationError(`Invalid YouTube video ID: ${videoId}`);
  }
  return id;
}

/**
 * Shared strict HTTPS + host allowlist parser (rejects non-HTTPS, credentials,
 * non-standard ports, and any host outside `allowedHosts`).
 */
function parseStrictHttpsUrl(
  rawUrl: string,
  allowedHosts: ReadonlySet<string>,
  hostErrorLabel: string,
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UrlValidationError("Malformed URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new UrlValidationError("Only HTTPS URLs are permitted.");
  }

  if (parsed.username || parsed.password) {
    throw new UrlValidationError("URL credentials are not permitted.");
  }

  if (parsed.port && parsed.port !== "443") {
    throw new UrlValidationError("Non-standard ports are not permitted.");
  }

  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(host)) {
    throw new UrlValidationError(
      `Host "${host}" is not in the ${hostErrorLabel} allowlist.`,
    );
  }

  return parsed;
}

/**
 * Derives YouTube's long-form uploads playlist ID from a UC... channel ID by
 * replacing the "UC" prefix with "UULF" (excludes YouTube Shorts).
 */
export function toLongFormUploadsPlaylistId(channelId: ChannelId): string {
  const validId = assertValidChannelId(channelId);
  return `UULF${validId.slice(2)}`;
}

export function buildChannelUrl(channelId: ChannelId): CanonicalUrl {
  if (isPlaylist(channelId)) return "https://www.youtube.com/playlist?list=" + channelId;
  const id = assertValidChannelId(channelId);
  return `https://www.youtube.com/channel/${id}`;
}

export function buildChannelFeedUrl(
  channelId: ChannelId,
  excludeShorts = false,
): CanonicalUrl {
  if (isPlaylist(channelId)) return "https://www.youtube.com/feeds/videos.xml?playlist_id=" + channelId;
  const id = assertValidChannelId(channelId);
  if (excludeShorts) {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=${toLongFormUploadsPlaylistId(id)}`;
  }
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;
}

export function buildWatchUrl(videoId: VideoId): CanonicalUrl {
  const id = assertValidVideoId(videoId);
  return `https://www.youtube.com/watch?v=${id}`;
}

export function buildFallbackThumbnailUrl(videoId: VideoId): CanonicalUrl {
  const id = assertValidVideoId(videoId);
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

/**
 * Strictly validates that an outbound network fetch targets ONLY an allowlisted
 * `https://www.youtube.com` Atom feed (`channel_id` or `UULF` long-form playlist)
 * or handle/legacy channel lookup endpoint. `/channel/UC...` pages are excluded
 * because UC... IDs resolve offline with zero HTTP requests.
 */
export function validateYouTubeFetchUrl(rawUrl: string): URL {
  const parsed = parseStrictHttpsUrl(rawUrl, ALLOWED_FETCH_HOSTS, "YouTube fetch");
  const pathname = parsed.pathname;
  if (parsed.hash) throw new UrlValidationError("Fragments are not supported in outbound requests.");
  if (pathname === "/feeds/videos.xml") {
    if ([...parsed.searchParams].length !== 1) {
      throw new UrlValidationError("A feed request must contain exactly one identifier.");
    }
    const channelId = parsed.searchParams.get("channel_id");
    const playlistId = parsed.searchParams.get("playlist_id");
    if (channelId && isValidChannelId(channelId)) {
      return parsed;
    }
    if (playlistId && (isPlaylist(playlistId) || YOUTUBE_LONGFORM_PLAYLIST_ID_REGEX.test(playlistId))) {
      return parsed;
    }
    throw new UrlValidationError(
      "YouTube feed URL must contain a valid channel_id (UC...) or UULF playlist_id.",
    );
  }

  if (parsed.search) throw new UrlValidationError("Unexpected channel lookup parameters.");
  if (/^\/@[A-Za-z0-9._-]{3,30}\/?$/.test(pathname)) {
    return parsed;
  }

  if (/^\/(c|user)\/[A-Za-z0-9._-]{1,64}\/?$/.test(pathname)) {
    return parsed;
  }

  throw new UrlValidationError(
    `Path "${pathname}" is not a permitted YouTube feed or handle lookup endpoint.`,
  );
}

/**
 * Validates that a thumbnail URL uses HTTPS and an allowlisted `i*.ytimg.com` host.
 */
export function validateThumbnailUrl(rawUrl?: string, expectedId?: string): CanonicalUrl | undefined {
  if (!rawUrl) return undefined;
  try {
    const url = parseStrictHttpsUrl(rawUrl, ALLOWED_THUMBNAIL_HOSTS, "YouTube thumbnail");
    const match = /^\/(vi|vi_webp)\/([A-Za-z0-9_-]{11})\/(?:(?:hq|mq|sd|maxres)?default|[0-3])\.(?:jpg|webp)$/.exec(url.pathname);
    if (!match || (expectedId !== undefined && match[2] !== expectedId)) return undefined;
    // Discard unrelated parameters from feeds and backup files.
    return url.origin + url.pathname;
  } catch {
    return undefined;
  }
}

/**
 * Canonicalizes any valid YouTube video URL (watch, youtu.be, shorts, embed, live)
 * to `https://www.youtube.com/watch?v=<videoId>` for reliable deduplication.
 */
export function canonicalizeYouTubeVideoUrl(rawUrl: string): CanonicalUrl | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_WATCH_LINK_HOSTS.has(host)) {
    return null;
  }

  let candidateId = "";
  if (host === "youtu.be") {
    candidateId = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
  } else if (parsed.pathname === "/watch") {
    candidateId = parsed.searchParams.get("v") ?? "";
  } else {
    const match = parsed.pathname.match(
      /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/,
    );
    candidateId = match?.[1] ?? "";
  }

  return isValidVideoId(candidateId) ? buildWatchUrl(candidateId) : null;
}

/**
 * Parses user-provided channel input into either an offline-resolvable UC... ID
 * or a canonical `https://www.youtube.com/...` handle/legacy lookup URL.
 */
export function parseChannelInput(rawInput: string): ParsedChannelInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new UrlValidationError(
      "Please enter a YouTube channel URL, channel ID, or @handle.",
    );
  }

  if (isValidChannelId(trimmed)) {
    return { kind: "channel_id", channelId: trimmed };
  }

  if (isValidHandle(trimmed)) {
    return {
      kind: "handle",
      handle: trimmed,
      lookupUrl: `https://www.youtube.com/${trimmed}`,
    };
  }

  let candidateUrl = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidateUrl)) {
    if (/^(www\.|m\.)?youtube\.com\//i.test(candidateUrl)) {
      candidateUrl = `https://${candidateUrl}`;
    } else {
      throw new UrlValidationError(
        "Unrecognized channel input. Provide a YouTube channel URL, channel ID (UC...), or @handle.",
      );
    }
  }

  const parsed = parseStrictHttpsUrl(
    candidateUrl,
    ACCEPTED_INPUT_YOUTUBE_HOSTS,
    "YouTube channel",
  );
  const key = parsed.pathname === "/feeds/videos.xml" ? "playlist_id" : "list";
  const ids = parsed.searchParams.getAll(key);
  if (["/playlist","/watch","/feeds/videos.xml"].includes(parsed.pathname) && ids.length) {
    if (ids.length !== 1 || parsed.searchParams.has("channel_id")) throw new UrlValidationError("Ambiguous playlist");
    if (isPlaylist(ids[0])) return {kind:"channel_id",channelId:ids[0],feedUrl:buildChannelFeedUrl(ids[0])};
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");

  if (pathname === "/feeds/videos.xml") {
    const channelId = parsed.searchParams.get("channel_id");
    if (channelId && isValidChannelId(channelId)) {
      return {
        kind: "channel_id",
        channelId,
        feedUrl: buildChannelFeedUrl(channelId, false),
      };
    }
    const playlistId = parsed.searchParams.get("playlist_id");
    if (playlistId && YOUTUBE_LONGFORM_PLAYLIST_ID_REGEX.test(playlistId)) {
      const derivedChannelId = `UC${playlistId.slice(4)}`;
      if (isValidChannelId(derivedChannelId)) {
        return {
          kind: "channel_id",
          channelId: derivedChannelId,
          feedUrl: buildChannelFeedUrl(derivedChannelId, true),
        };
      }
    }
    throw new UrlValidationError(
      "Feed URL must specify a valid YouTube channel_id (UC...) or UULF playlist_id.",
    );
  }

  const channelMatch = pathname.match(
    /^\/channel\/(UC[A-Za-z0-9_-]{22})(?:\/(?:featured|videos|shorts|streams|playlists|community|about))?$/i,
  );
  if (channelMatch && isValidChannelId(channelMatch[1])) {
    return { kind: "channel_id", channelId: channelMatch[1] };
  }

  const handleMatch = pathname.match(
    /^\/(@[A-Za-z0-9._-]{3,30})(?:\/(?:featured|videos|shorts|streams|playlists|community|about))?$/i,
  );
  if (handleMatch && isValidHandle(handleMatch[1])) {
    const handle = handleMatch[1];
    return {
      kind: "handle",
      handle,
      lookupUrl: `https://www.youtube.com/${handle}`,
    };
  }

  const legacyMatch = pathname.match(
    /^\/(c|user)\/([A-Za-z0-9._-]{1,64})(?:\/(?:featured|videos|shorts|streams|playlists|about))?$/i,
  );
  if (legacyMatch) {
    const pathType = legacyMatch[1].toLowerCase() as "c" | "user";
    const slug = legacyMatch[2];
    return {
      kind: "legacy_path",
      pathType,
      slug,
      lookupUrl: `https://www.youtube.com/${pathType}/${slug}`,
    };
  }

  throw new UrlValidationError(
    "URL does not point to a recognized YouTube channel, handle, or Atom feed.",
  );
}
