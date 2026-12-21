import { describe, it } from "node:test";
import { expect } from "expect";
import {
  buildChannelFeedUrl,
  canonicalizeYouTubeVideoUrl,
  parseChannelInput,
  toLongFormUploadsPlaylistId,
  UrlValidationError,
  validateThumbnailUrl,
  validateYouTubeFetchUrl,
} from "../src/security/urlValidator";

const VALID_CHANNEL_ID = "UC_x5XG1OV2P6uZZ5FSM9Ttw";

describe("URL Validator & Security Allowlist", () => {
  it("accepts raw channel ID, channel URL, handle, and feed URL and canonicalizes lookup URLs to www.youtube.com", () => {
    expect(parseChannelInput(VALID_CHANNEL_ID)).toEqual({
      kind: "channel_id",
      channelId: VALID_CHANNEL_ID,
    });

    expect(
      parseChannelInput(`https://m.youtube.com/channel/${VALID_CHANNEL_ID}/videos`),
    ).toEqual({
      kind: "channel_id",
      channelId: VALID_CHANNEL_ID,
    });

    expect(parseChannelInput("@OpenTubeDemo")).toEqual({
      kind: "handle",
      handle: "@OpenTubeDemo",
      lookupUrl: "https://www.youtube.com/@OpenTubeDemo",
    });

    expect(parseChannelInput("https://m.youtube.com/@OpenTubeDemo/streams")).toEqual({
      kind: "handle",
      handle: "@OpenTubeDemo",
      lookupUrl: "https://www.youtube.com/@OpenTubeDemo",
    });

    const feedParsed = parseChannelInput(
      `https://youtube.com/feeds/videos.xml?channel_id=${VALID_CHANNEL_ID}`,
    );
    expect(feedParsed).toEqual({
      kind: "channel_id",
      channelId: VALID_CHANNEL_ID,
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${VALID_CHANNEL_ID}`,
    });
  });

  it("supports UULF long-form playlist feed URLs (Shorts exclusion) and rejects unsupported playlist identifiers", () => {
    expect(toLongFormUploadsPlaylistId(VALID_CHANNEL_ID)).toBe(
      "UULF_x5XG1OV2P6uZZ5FSM9Ttw",
    );
    const uulfUrl = buildChannelFeedUrl(VALID_CHANNEL_ID, true);
    expect(uulfUrl).toBe(
      "https://www.youtube.com/feeds/videos.xml?playlist_id=UULF_x5XG1OV2P6uZZ5FSM9Ttw",
    );
    expect(() => validateYouTubeFetchUrl(uulfUrl)).not.toThrow();

    // Reject Shorts feeds and malformed public IDs
    expect(() =>
      validateYouTubeFetchUrl(
        "https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH_x5XG1OV2P6uZZ5FSM9Ttw",
      ),
    ).toThrow(UrlValidationError);
    expect(() =>
      validateYouTubeFetchUrl(
        "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1234567890abcdefghij12",
      ),
    ).toThrow(UrlValidationError);
  });

  it("enforces strict www.youtube.com fetch allowlist and blocks /channel/UC... page fetches, non-HTTPS, SSRF, and credentials", () => {
    const forbidden = [
      "https://evil.example.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
      "https://m.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
      "https://youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
      // /channel/UC... resolves offline and must not be fetched via HTTP
      `https://www.youtube.com/channel/${VALID_CHANNEL_ID}`,
      "http://www.youtube.com/@OpenTubeDemo",
      "https://127.0.0.1/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw",
      "https://169.254.169.254/latest/meta-data/",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@www.youtube.com/@OpenTubeDemo",
      "https://www.youtube.com:8443/@OpenTubeDemo",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com.evil.com/@OpenTubeDemo",
    ];

    for (const url of forbidden) {
      expect(() => validateYouTubeFetchUrl(url)).toThrow(UrlValidationError);
    }
  });

  it("validates strict i*.ytimg.com thumbnail CDN allowlist and rejects other hosts", () => {
    expect(
      validateThumbnailUrl("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"),
    ).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(
      validateThumbnailUrl("https://i4.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"),
    ).toBe("https://i4.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    // Unspecified hosts rejected per ARCHITECTURE.md §5.1
    expect(
      validateThumbnailUrl("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg"),
    ).toBeUndefined();
    expect(
      validateThumbnailUrl("https://yt3.ggpht.com/avatar.jpg"),
    ).toBeUndefined();
    expect(
      validateThumbnailUrl("http://i2.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"),
    ).toBeUndefined();
    expect(
      validateThumbnailUrl("https://tracker.evil.com/pixel.png"),
    ).toBeUndefined();
  });

  it("canonicalizes all YouTube video URL formats for deduplication", () => {
    const expected = "https://www.youtube.com/watch?v=aBcDeFgHiJ1";
    expect(
      canonicalizeYouTubeVideoUrl(
        "https://www.youtube.com/watch?v=aBcDeFgHiJ1&t=42s&feature=share",
      ),
    ).toBe(expected);
    expect(canonicalizeYouTubeVideoUrl("https://youtu.be/aBcDeFgHiJ1?si=xyz")).toBe(
      expected,
    );
    expect(canonicalizeYouTubeVideoUrl("https://m.youtube.com/shorts/aBcDeFgHiJ1")).toBe(
      expected,
    );
    expect(canonicalizeYouTubeVideoUrl("https://youtube.com/embed/aBcDeFgHiJ1")).toBe(
      expected,
    );
    expect(canonicalizeYouTubeVideoUrl("https://example.com/watch?v=aBcDeFgHiJ1")).toBeNull();
  });
});
