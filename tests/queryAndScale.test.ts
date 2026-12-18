import { describe, it } from "node:test";
import { expect } from "expect";
import { buildDemoLibraryData } from "../src/demo/demoData";
import { computeLibraryCounts, queryVideos } from "../src/services/queryService";
import { createEmptyData } from "../src/types/models";

describe("Search, Filtering, Nested Collections & Large Subscription Libraries", () => {
  it("filters by sidebar section, channel, nested collection, status, date range, and search", () => {
    const data = buildDemoLibraryData("2026-11-24T12:00:00.000Z");
    const now = new Date("2026-11-24T12:00:00.000Z");

    // Unwatched queue includes new + unwatched + watching, excludes watched
    const unwatched = queryVideos(data, { sidebarSection: "unwatched", now });
    expect(unwatched.every((v) => v.watchStatus !== "watched")).toBe(true);
    expect(unwatched.length).toBe(7);

    // Watch Later section
    const watchLater = queryVideos(data, { sidebarSection: "watch_later", now });
    expect(watchLater.every((v) => v.watchLater)).toBe(true);
    expect(watchLater.length).toBe(3);

    // Watched History
    const watched = queryVideos(data, { sidebarSection: "watched", now });
    expect(watched.every((v) => v.watchStatus === "watched")).toBe(true);
    expect(watched.length).toBe(4);

    // Nested collection filter: "col_eng" (Engineering) must include channels in "col_sys" and "col_local"
    const engVideos = queryVideos(data, { collectionId: "col_eng", now });
    expect(engVideos.length).toBe(7);

    // Publication date filter: Today (2026-11-24)
    const todayVideos = queryVideos(data, { dateRange: "today", now });
    expect(todayVideos.length).toBe(2);

    // Last 7 days
    const last7d = queryVideos(data, { dateRange: "7d", now });
    expect(last7d.length).toBe(6);

    // Search across title, description, channel, and collection name
    const searchSchlieren = queryVideos(data, { search: "schlieren airflow", now });
    expect(searchSchlieren.map((v) => v.id)).toEqual(["dOptVid0001"]);

    // Rolled-up counts for nested collections
    const counts = computeLibraryCounts(data);
    expect(counts.newTotal).toBe(3);
    expect(counts.newByCollection["col_eng"]).toBe(2); // 1 in col_sys + 1 in col_local
    expect(counts.newByCollection["col_sci"]).toBe(1);
  });

  it("handles large subscription libraries (500 channels / 10,000 videos) swiftly", () => {
    const data = createEmptyData();
    const rootColId = "col_root";
    const subColId = "col_sub";
    data.collections[rootColId] = {
      id: rootColId,
      name: "Large Root",
      parentId: null,
      sortOrder: 0,
      createdAt: "2026-01-01T00:00:00Z",
    };
    data.collections[subColId] = {
      id: subColId,
      name: "Large Sub",
      parentId: rootColId,
      sortOrder: 0,
      createdAt: "2026-01-01T00:00:00Z",
    };

    const baseTime = Date.parse("2026-11-24T00:00:00Z");

    for (let c = 0; c < 500; c += 1) {
      const chId = `UCscaleChan${String(c).padStart(13, "0")}`;
      data.channels[chId] = {
        id: chId,
        title: `Channel ${c}`,
        url: `https://www.youtube.com/channel/${chId}`,
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${chId}`,
        excludeShorts: false,
        collectionId: c % 2 === 0 ? subColId : null,
        addedAt: "2026-01-01T00:00:00Z",
        consecutiveFailures: 0,
      };

      for (let v = 0; v < 20; v += 1) {
        const idx = c * 20 + v;
        const vidId = `V${String(idx).padStart(10, "0")}`;
        const status =
          v === 0 ? "new" : v < 10 ? "unwatched" : v === 10 ? "watching" : "watched";
        data.videos[vidId] = {
          id: vidId,
          channelId: chId,
          channelTitle: `Channel ${c}`,
          title: idx === 7777 ? "Needle In Haystack Compiler Talk" : `Video ${idx} Topic ${v}`,
          url: `https://www.youtube.com/watch?v=${vidId}`,
          description: `Metadata description ${idx}`,
          publishedAt: new Date(baseTime - idx * 60_000).toISOString(),
          discoveredAt: "2026-11-24T00:00:00Z",
          lastSeenInFeedAt: "2026-11-24T00:00:00Z",
          inLatestFeed: v < 15,
          watchStatus: status,
          watchLater: idx % 50 === 0,
        };
      }
    }

    const t0 = performance.now();
    const counts = computeLibraryCounts(data);
    const searchHits = queryVideos(data, {
      collectionId: rootColId,
      search: "needle compiler",
    });
    const unwatchedQueue = queryVideos(data, {
      sidebarSection: "unwatched",
      sortOrder: "newest",
    });
    const elapsedMs = performance.now() - t0;

    expect(counts.all).toBe(10_000);
    expect(counts.newTotal).toBe(500);
    expect(counts.unwatchedQueue).toBe(5500);
    expect(counts.watched).toBe(4500);
    expect(counts.watchLater).toBe(200);
    expect(counts.newByCollection[rootColId]).toBe(250);
    expect(searchHits.map((v) => v.id)).toEqual(["V0000007777"]);
    expect(unwatchedQueue).toHaveLength(5500);
    // Ensure fast responsiveness even on 10,000 videos
    expect(elapsedMs).toBeLessThan(1000);
  });
});
