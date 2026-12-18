import { describe, it } from "node:test";
import { expect } from "expect";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { RefreshService } from "../src/services/refreshService";
import { HttpClient, HttpNetworkError, HttpResponse } from "../src/network/httpClient";
import { HostRateLimiter } from "../src/network/rateLimiter";
import { MemoryVaultAdapter, NoteService } from "../src/services/noteService";
import { StoreChangeKind } from "../src/types/models";

const CH_ID = "UCrefreshTestChannel0001";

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

function buildFeedXml(
  channelId: string,
  channelTitle: string,
  videos: Array<{ id: string; title: string; published: string }>,
): string {
  const entries = videos
    .map(
      (v) => `
  <entry>
    <yt:videoId>${v.id}</yt:videoId>
    <yt:channelId>${channelId}</yt:channelId>
    <title>${v.title}</title>
    <published>${v.published}</published>
    <media:group>
      <media:description>Description for ${v.title}</media:description>
      <media:thumbnail url="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg"/>
    </media:group>
  </entry>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>${channelId}</yt:channelId>
  <title>${channelTitle}</title>
  ${entries}
</feed>`;
}

describe("RefreshService: Discovery, Deduplication, Status Preservation, Privacy & Error Resilience", () => {
  it("detects new videos, prevents duplicates, preserves status, emits refresh-state, and retains videos dropped from recent feed", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();
    await store.addChannel({ id: CH_ID, title: "Test Lab" });

    const observedEventKinds: StoreChangeKind[] = [];
    store.subscribe((evt) => {
      for (const k of evt.kinds) observedEventKinds.push(k);
    });

    let feedVersion = 1;
    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        if (feedVersion === 1) {
          return {
            status: 200,
            headers: { etag: '"v1"' },
            url,
            text: buildFeedXml(CH_ID, "Test Lab", [
              { id: "Vid00000001", title: "Episode 1", published: "2026-11-10T10:00:00Z" },
              { id: "Vid00000002", title: "Episode 2", published: "2026-11-11T10:00:00Z" },
              { id: "Vid00000002", title: "Episode 2 Duplicate", published: "2026-11-11T10:00:00Z" },
            ]),
          };
        }
        return {
          status: 200,
          headers: { etag: '"v2"' },
          url,
          text: buildFeedXml(CH_ID, "Test Lab Renamed", [
            { id: "Vid00000002", title: "Episode 2 (Edited)", published: "2026-11-11T10:00:00Z" },
            { id: "Vid00000003", title: "Episode 3", published: "2026-11-12T10:00:00Z" },
          ]),
        };
      },
    };

    const refresh = new RefreshService(store, mockHttp, createFastLimiter());

    const r1 = await refresh.refreshChannel(CH_ID);
    expect(r1.ok).toBe(true);
    expect(r1.newVideosCount).toBe(2);
    expect(r1.duplicateEntriesSkipped).toBe(1);
    expect(observedEventKinds).toContain("refresh-state");
    expect(store.listVideos()).toHaveLength(2);
    expect(store.getVideo("Vid00000001")?.watchStatus).toBe("new");
    expect(store.getVideo("Vid00000002")?.watchStatus).toBe("new");

    await store.setVideoStatus("Vid00000001", "watched");
    await store.setVideoStatus("Vid00000002", "watching");
    await store.toggleWatchLater("Vid00000002", true);

    feedVersion = 2;
    const r2 = await refresh.refreshChannel(CH_ID);
    expect(r2.ok).toBe(true);
    expect(r2.newVideosCount).toBe(1);
    expect(r2.preservedOfflineCount).toBe(1);
    expect(store.listVideos()).toHaveLength(3);

    const v1 = store.getVideo("Vid00000001")!;
    expect(v1.inLatestFeed).toBe(false);
    expect(v1.watchStatus).toBe("watched");

    const v2 = store.getVideo("Vid00000002")!;
    expect(v2.title).toBe("Episode 2 (Edited)");
    expect(v2.watchStatus).toBe("watching");
    expect(v2.watchLater).toBe(true);

    const v3 = store.getVideo("Vid00000003")!;
    expect(v3.watchStatus).toBe("new");
    expect(v3.inLatestFeed).toBe(true);
  });

  it("enforces loadRemoteThumbnails: false end-to-end across refresh, store, and generated notes", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    await store.updateSettings({ loadRemoteThumbnails: false });
    await store.addChannel({ id: CH_ID, title: "Private Lab" });

    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        return {
          status: 200,
          headers: {},
          url,
          text: buildFeedXml(CH_ID, "Private Lab", [
            { id: "VidNoImg001", title: "Zero Image Requests", published: "2026-11-22T10:00:00Z" },
          ]),
        };
      },
    };

    const refresh = new RefreshService(store, mockHttp, createFastLimiter());
    const res = await refresh.refreshChannel(CH_ID);
    expect(res.ok).toBe(true);

    const video = store.getVideo("VidNoImg001")!;
    expect(video.thumbnailUrl).toBeUndefined();

    const vault = new MemoryVaultAdapter();
    const noteService = new NoteService(vault);
    const note = await noteService.createOrUpdateVideoNote(
      video,
      store.getChannel(CH_ID),
      "",
      store.getSettings(),
    );
    const md = await vault.read(note.path);
    expect(md).not.toContain("thumbnail:");
    expect(md).not.toContain("ytimg.com");
  });

  it("handles HTTP errors, network timeouts, and malformed XML gracefully while keeping cache intact", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    await store.addChannel({ id: CH_ID, title: "Resilient Channel" });

    let mode: "ok" | "http500" | "timeout" | "badxml" | "304" = "ok";
    const mockHttp: HttpClient = {
      async get(url): Promise<HttpResponse> {
        if (mode === "ok") {
          return {
            status: 200,
            headers: { etag: '"cached-etag"' },
            url,
            text: buildFeedXml(CH_ID, "Resilient Channel", [
              { id: "VidCache001", title: "Cached Video", published: "2026-11-15T10:00:00Z" },
            ]),
          };
        }
        if (mode === "http500") {
          return { status: 500, headers: {}, url, text: "Internal Server Error" };
        }
        if (mode === "timeout") {
          throw new HttpNetworkError("Request timed out", url);
        }
        if (mode === "badxml") {
          return { status: 200, headers: {}, url, text: "<html>Not XML</html>" };
        }
        return { status: 304, headers: {}, url, text: "" };
      },
    };

    const refresh = new RefreshService(store, mockHttp, createFastLimiter());

    const okRes = await refresh.refreshChannel(CH_ID);
    expect(okRes.ok).toBe(true);
    await store.setVideoStatus("VidCache001", "watched");

    mode = "http500";
    const err1 = await refresh.refreshChannel(CH_ID);
    expect(err1.ok).toBe(false);
    expect(err1.fromCacheFallback).toBe(true);
    expect(store.getChannel(CH_ID)?.consecutiveFailures).toBe(1);
    expect(store.getChannel(CH_ID)?.cachedFeed?.videoIds).toEqual(["VidCache001"]);
    expect(store.getVideo("VidCache001")?.watchStatus).toBe("watched");

    mode = "timeout";
    const err2 = await refresh.refreshChannel(CH_ID);
    expect(err2.ok).toBe(false);
    expect(store.getChannel(CH_ID)?.consecutiveFailures).toBe(2);

    mode = "badxml";
    const err3 = await refresh.refreshChannel(CH_ID);
    expect(err3.ok).toBe(false);
    expect(store.getChannel(CH_ID)?.consecutiveFailures).toBe(3);

    mode = "304";
    const ok304 = await refresh.refreshChannel(CH_ID);
    expect(ok304.ok).toBe(true);
    expect(ok304.fromCacheFallback).toBe(true);
    expect(store.getChannel(CH_ID)?.consecutiveFailures).toBe(0);
    expect(store.getChannel(CH_ID)?.lastError).toBeUndefined();
    expect(store.getVideo("VidCache001")?.watchStatus).toBe("watched");
  });

  it("never marks a video watched merely because its URL was opened", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    await store.addChannel({ id: CH_ID, title: "Channel" });
    await store.mergeFeedEntries(
      CH_ID,
      [
        {
          videoId: "VidOpen0001",
          channelId: CH_ID,
          channelTitle: "Channel",
          title: "Long Lecture",
          url: "https://www.youtube.com/watch?v=VidOpen0001",
          description: "",
          publishedAt: "2026-11-20T10:00:00Z",
        },
      ],
      "2026-11-20T12:00:00Z",
    );

    expect(store.getVideo("VidOpen0001")?.watchStatus).toBe("new");
    await store.recordVideoOpened("VidOpen0001", "2026-11-21T08:00:00Z");
    const afterOpen = store.getVideo("VidOpen0001")!;
    expect(afterOpen.watchStatus).toBe("new");
    expect(afterOpen.lastOpenedAt).toBe("2026-11-21T08:00:00Z");
  });
});

it("retries only failed, active subscriptions and keeps the full refresh timestamp", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  const ids = [CH_ID, CH_ID.slice(0,-1)+"2", CH_ID.slice(0,-1)+"3"];
  for (const id of ids) await store.addChannel({ id, title: id });
  const now = new Date().toISOString();
  await store.recordChannelRefreshFailure(ids[0], "Timeout", now);
  await store.recordChannelRefreshFailure(ids[1], "Timeout", now);
  await store.updateChannel(ids[1], { paused: true });
  const calls: string[] = [];
  const service = new RefreshService(store, { async get(url) {
    calls.push(url);
    return { url, headers: {}, status: 200, text: buildFeedXml(CH_ID,"Lab",[]) };
  } }, createFastLimiter());
  const result = await service.refreshAll({ failedOnly: true });
  expect(calls).toEqual([store.getChannel(CH_ID)?.feedUrl, "https://www.youtube.com/feeds/videos.xml?playlist_id=UULF" + CH_ID.slice(2)]);
  expect(result.succeeded).toBe(1);
  expect(store.getChannel(CH_ID)?.lastError).toBeFalsy();
  expect(store.getChannel(ids[1])?.lastError).toBe("Timeout");
  expect(store.getData().lastGlobalRefreshAt).toBeUndefined();
  expect((await service.refreshAll({ failedOnly: true })).totalChannels).toBe(0);
});

it("shares overlapping batches and reports bounded progress even on feed errors", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.updateSettings({ maxConcurrentRequests: 2 });
  for (let n = 0; n < 6; n++) await store.addChannel({ id: CH_ID.slice(0,-1)+n, title: "Lab" });
  let calls = 0;
  const service = new RefreshService(store, { async get(url) {
    calls++;
    return { url, headers: {}, status: 503, text: "" };
  } }, createFastLimiter());
  const steps: number[] = [];
  const active: number[] = [];
  service.subscribe(state => {
    if (state.progress) steps.push(state.progress.completed);
    active.push(state.activeChannelIds.size);
  });
  const first = service.refreshAll();
  expect(service.refreshAll()).toBe(first);
  expect((await first).failed).toBe(6);
  expect(calls).toBe(6);
  expect([...new Set(steps)]).toEqual([0,1,2,3,4,5,6]);
  expect(Math.max(...active)).toBeLessThanOrEqual(2);
  expect(service.getRuntimeState().progress).toBeUndefined();
  expect(service.getRuntimeState().isGlobalRefreshing).toBe(false);
});
