import { CanonicalUrl, ChannelId } from "../types/models";
import { HttpClient } from "./httpClient";
import { HostRateLimiter } from "./rateLimiter";
import { parseYouTubeAtomFeed } from "./atomFeedParser";
import {
  buildChannelFeedUrl,
  buildChannelUrl,
  isValidChannelId, isPlaylist,
  parseChannelInput,
  UrlValidationError,
} from "../security/urlValidator";

export interface ResolvedChannel {
  channelId: ChannelId;
  title: string;
  handle?: string;
  url: CanonicalUrl;
  feedUrl: CanonicalUrl;
  excludeShorts: boolean;
}

export interface ChannelResolveOptions {
  excludeShorts?: boolean;
  /**
   * Defaults to `false` per ARCHITECTURE.md §3:
   * - UC... IDs and `/channel/UC...` URLs resolve offline with ZERO HTTP requests.
   * - `@handle` and legacy `/c/` or `/user/` URLs perform a SINGLE HTTPS fetch.
   * Callers that want to verify the Atom feed immediately during resolution may set `verifyFeed: true`.
   */
  verifyFeed?: boolean;
  timeoutMs?: number;
}

export class ChannelResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChannelResolutionError";
  }
}

/**
 * Extracts a canonical YouTube UC... channel ID from static YouTube channel HTML
 * using only the documented static metadata patterns (`rel="canonical"`,
 * `externalId`, `channelId`) without executing any scripts.
 */
export function extractChannelIdFromHtml(html: string): ChannelId | null {
  if (!html) return null;

  const patterns: RegExp[] = [
    /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/i,
    /<link\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"\s+rel="canonical"/i,
    /"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/,
    /"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && isValidChannelId(match[1])) {
      return match[1];
    }
  }

  return null;
}

export class ChannelResolver {
  constructor(
    private readonly httpClient: HttpClient,
    private readonly rateLimiter: HostRateLimiter,
  ) {}

  async resolve(
    rawInput: string,
    options: ChannelResolveOptions = {},
  ): Promise<ResolvedChannel> {
    let parsed;
    try {
      parsed = parseChannelInput(rawInput);
    } catch (error) {
      if (error instanceof UrlValidationError) {
        throw new ChannelResolutionError(error.message);
      }
      throw error;
    }

    const excludeShorts = /\/videos\/?(?:[?#]|$)/i.test(rawInput.trim().split(/[?#]/)[0]) || Boolean(options.excludeShorts);
    const verifyFeed = options.verifyFeed ?? false;

    let channelId: ChannelId;
    let handle: string | undefined;

    if (parsed.kind === "channel_id") {
      // Resolves completely offline with zero HTTP requests
      channelId = parsed.channelId;
    } else {
      if (parsed.kind === "handle") {
        handle = parsed.handle;
      }

      // Single allowlisted HTTPS fetch to www.youtube.com
      const response = await this.rateLimiter.schedule(parsed.lookupUrl, () =>
        this.httpClient.get(parsed.lookupUrl, {
          timeoutMs: options.timeoutMs,
        }),
      );

      if (response.status >= 400) {
        throw new ChannelResolutionError(
          `Could not resolve channel page (HTTP ${response.status}).`,
        );
      }

      const extractedId = extractChannelIdFromHtml(response.text);
      if (!extractedId) {
        throw new ChannelResolutionError(
          "Could not locate a YouTube channel ID (UC...) on that channel page. Try pasting the channel's UC... ID directly.",
        );
      }

      channelId = extractedId;
    }

    const feedUrl =
      parsed.kind === "channel_id" && parsed.feedUrl
        ? parsed.feedUrl
        : buildChannelFeedUrl(channelId, excludeShorts);

    let title = handle ?? channelId;

    if (verifyFeed) {
      const feedResponse = await this.rateLimiter.schedule(feedUrl, () =>
        this.httpClient.get(feedUrl, {
          timeoutMs: options.timeoutMs,
        }),
      );

      if (feedResponse.status >= 400) {
        throw new ChannelResolutionError(
          `Channel Atom feed returned HTTP ${feedResponse.status}.`,
        );
      }

      const parsedFeed = parseYouTubeAtomFeed(feedResponse.text, {
        fallbackChannelId: channelId,
        fallbackChannelTitle: title,
      });
      if (parsedFeed.feed.channelTitle) {
        title = parsedFeed.feed.channelTitle;
      }
    }

    return {
      channelId,
      title,
      handle,
      url: buildChannelUrl(channelId),
      feedUrl,
      excludeShorts: !isPlaylist(channelId) && (feedUrl.includes("playlist_id=UULF") || excludeShorts),
    };
  }
}
