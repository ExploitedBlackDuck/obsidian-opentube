import { describe, it } from "node:test";
import { expect } from "expect";
import {
  ChannelResolver,
  ChannelResolutionError,
  extractChannelIdFromHtml,
} from "../src/network/channelResolver";
import { HttpClient, HttpResponse } from "../src/network/httpClient";
import { HostRateLimiter } from "../src/network/rateLimiter";

const SAMPLE_UC_ID = "UC1234567890abcdefghij12";

function createFastLimiter(): HostRateLimiter {
  let virtualNow = 1000;
  return new HostRateLimiter({
    maxConcurrentRequests: 2,
    minHostRequestIntervalMs: 100,
    now: () => virtualNow,
    sleep: async (ms) => {
      virtualNow += ms;
    },
  });
}

function makeAtomXml(channelId: string, title: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>${channelId}</yt:channelId>
  <title>${title}</title>
</feed>`;
}

describe("ChannelResolver", () => {
  it("resolves raw UC... IDs and /channel/UC... URLs completely offline with ZERO HTTP requests", async () => {
    const requestedUrls: string[] = [];
    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        requestedUrls.push(url);
        throw new Error("Should not make any HTTP requests for offline resolution");
      },
    };
    const resolver = new ChannelResolver(mockHttp, createFastLimiter());

    const r1 = await resolver.resolve(SAMPLE_UC_ID);
    expect(r1.channelId).toBe(SAMPLE_UC_ID);
    expect(r1.feedUrl).toBe(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${SAMPLE_UC_ID}`,
    );

    const r2 = await resolver.resolve(
      `https://www.youtube.com/channel/${SAMPLE_UC_ID}/videos`,
      { excludeShorts: true },
    );
    expect(r2.channelId).toBe(SAMPLE_UC_ID);
    expect(r2.feedUrl).toBe(
      `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF1234567890abcdefghij12`,
    );
    expect(requestedUrls).toHaveLength(0);
  });

  it("resolves a @handle URL with a SINGLE allowlisted HTTPS fetch to www.youtube.com", async () => {
    const requestedUrls: string[] = [];
    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        requestedUrls.push(url);
        return {
          status: 200,
          text: `<!doctype html><html><head>
            <link rel="canonical" href="https://www.youtube.com/channel/${SAMPLE_UC_ID}">
          </head><body></body></html>`,
          headers: {},
          url,
        };
      },
    };
    const resolver = new ChannelResolver(mockHttp, createFastLimiter());

    const resolved = await resolver.resolve("https://m.youtube.com/@OpticsBench");
    expect(resolved.channelId).toBe(SAMPLE_UC_ID);
    expect(resolved.handle).toBe("@OpticsBench");
    expect(resolved.feedUrl).toBe(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${SAMPLE_UC_ID}`,
    );
    // Strictly ONE fetch (no extra Atom feed fetch unless verifyFeed: true)
    expect(requestedUrls).toEqual(["https://www.youtube.com/@OpticsBench"]);
    const videos = await resolver.resolve("https://m.youtube.com/@OpticsBench/videos?view=0");
    expect(videos.excludeShorts).toBe(true);
    expect(videos.feedUrl).toBe("https://www.youtube.com/feeds/videos.xml?playlist_id=UULF" + SAMPLE_UC_ID.slice(2));
    expect(requestedUrls).toHaveLength(2);
  });

  it("supports optional verifyFeed: true when caller explicitly wants feed title verification", async () => {
    const requestedUrls: string[] = [];
    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        requestedUrls.push(url);
        return {
          status: 200,
          text: makeAtomXml(SAMPLE_UC_ID, "Verified Systems Lab"),
          headers: {},
          url,
        };
      },
    };
    const resolver = new ChannelResolver(mockHttp, createFastLimiter());

    const resolved = await resolver.resolve(SAMPLE_UC_ID, { verifyFeed: true });
    expect(resolved.title).toBe("Verified Systems Lab");
    expect(requestedUrls).toEqual([
      `https://www.youtube.com/feeds/videos.xml?channel_id=${SAMPLE_UC_ID}`,
    ]);
  });

  it("extracts only documented static HTML patterns (rel=canonical, externalId, channelId)", () => {
    expect(
      extractChannelIdFromHtml(
        `<link rel="canonical" href="https://www.youtube.com/channel/${SAMPLE_UC_ID}">`,
      ),
    ).toBe(SAMPLE_UC_ID);
    expect(
      extractChannelIdFromHtml(`{"externalId":"${SAMPLE_UC_ID}"}`),
    ).toBe(SAMPLE_UC_ID);
    expect(
      extractChannelIdFromHtml(`{"channelId":"${SAMPLE_UC_ID}"}`),
    ).toBe(SAMPLE_UC_ID);
    // Undocumented browseId / meta itemprop patterns are not matched
    expect(
      extractChannelIdFromHtml(`{"browseId":"${SAMPLE_UC_ID}"}`),
    ).toBeNull();
  });

  it("throws ChannelResolutionError on non-YouTube URLs or 404 channel pages", async () => {
    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        return { status: 404, text: "Not Found", headers: {}, url };
      },
    };
    const resolver = new ChannelResolver(mockHttp, createFastLimiter());

    await expect(resolver.resolve("https://vimeo.com/channel")).rejects.toThrow(
      ChannelResolutionError,
    );
    await expect(resolver.resolve("@NonExistentHandle")).rejects.toThrow(
      ChannelResolutionError,
    );
  });
});
