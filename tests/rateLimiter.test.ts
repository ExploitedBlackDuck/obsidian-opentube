import { describe, it } from "node:test";
import { expect } from "expect";
import { HostRateLimiter } from "../src/network/rateLimiter";
import { HttpNetworkError, ObsidianHttpClient } from "../src/network/httpClient";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { RefreshService } from "../src/services/refreshService";
import { MAX_CONCURRENT_REQUESTS, MIN_HOST_INTERVAL_MS } from "../src/types/models";

describe("HostRateLimiter & ObsidianHttpClient Bounded Network Controls", () => {
  it("clamps rate-limit config strictly to model bounds (1..6 concurrency, >= 100ms per-host)", () => {
    const limiter = new HostRateLimiter({
      maxConcurrentRequests: 50,
      minHostRequestIntervalMs: 0,
    });
    expect(limiter.getConfig()).toEqual({
      maxConcurrentRequests: MAX_CONCURRENT_REQUESTS,
      minHostRequestIntervalMs: MIN_HOST_INTERVAL_MS,
    });

    limiter.updateConfig({
      maxConcurrentRequests: 0,
      minHostRequestIntervalMs: 999999,
    });
    expect(limiter.getConfig()).toEqual({
      maxConcurrentRequests: 1,
      minHostRequestIntervalMs: 10000,
    });
  });

  it("never exceeds configured maxConcurrentRequests across many simultaneous requests", async () => {
    let virtualNow = 1000;
    const limiter = new HostRateLimiter({
      maxConcurrentRequests: 3,
      minHostRequestIntervalMs: 100,
      now: () => virtualNow,
      sleep: async (ms) => {
        virtualNow += ms;
      },
    });

    let active = 0;
    let observedPeak = 0;

    const tasks = Array.from({ length: 20 }, (_, i) =>
      limiter.schedule(`https://host-${i % 5}.youtube.com/feed`, async () => {
        active += 1;
        if (active > observedPeak) observedPeak = active;
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
        return i;
      }),
    );

    const results = await Promise.all(tasks);
    expect(results).toHaveLength(20);
    expect(observedPeak).toBeLessThanOrEqual(3);
    expect(limiter.getMetrics().peakConcurrency).toBeLessThanOrEqual(3);
    expect(limiter.getMetrics().totalDispatched).toBe(20);
  });

  it("enforces per-host minimum interval between consecutive dispatches", async () => {
    let virtualNow = 1000;
    const sleepCalls: number[] = [];
    const dispatchTimestamps: number[] = [];

    const limiter = new HostRateLimiter({
      maxConcurrentRequests: 4,
      minHostRequestIntervalMs: 250,
      now: () => virtualNow,
      sleep: async (ms: number) => {
        sleepCalls.push(ms);
        virtualNow += ms;
      },
    });

    await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        limiter.schedule("https://www.youtube.com/feeds/videos.xml", async () => {
          dispatchTimestamps.push(virtualNow);
          return idx;
        }),
      ),
    );

    expect(dispatchTimestamps).toHaveLength(5);
    for (let i = 1; i < dispatchTimestamps.length; i += 1) {
      expect(dispatchTimestamps[i] - dispatchTimestamps[i - 1]).toBeGreaterThanOrEqual(250);
    }
    expect(sleepCalls.length).toBe(4);
  });

  it("bounds underlying in-flight requests even when non-abortable transport calls time out", async () => {
    const resolvers: Array<() => void> = [];
    const client = new ObsidianHttpClient({
      maxUnderlyingInFlight: 2,
      transport: () =>
        new Promise((resolve) => {
          resolvers.push(() => resolve({ status: 200, text: "", headers: {} }));
        }),
    });

    const feedUrl =
      "https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890abcdefghij12";

    // Two requests time out quickly while their underlying transport promises remain unsettled
    await expect(client.get(feedUrl, { timeoutMs: 15 })).rejects.toThrow(HttpNetworkError);
    await expect(client.get(feedUrl, { timeoutMs: 15 })).rejects.toThrow(HttpNetworkError);
    expect(client.getUnderlyingInFlightCount()).toBe(2);

    // Third request is refused immediately by the saturation guard rather than spawning unbounded calls
    await expect(client.get(feedUrl, { timeoutMs: 50 })).rejects.toThrow(
      /Network saturation guard/,
    );

    // Once the hanging transports settle, slots are reclaimed cleanly
    for (const r of resolvers) r();
    await new Promise((r) => setTimeout(r, 10));
    expect(client.getUnderlyingInFlightCount()).toBe(0);
  });

  it("updates ObsidianHttpClient in-flight ceiling when maxConcurrentRequests setting increases or decreases", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    await store.updateSettings({
      maxConcurrentRequests: 1,
      minHostRequestIntervalMs: 100,
    });

    const channelIds = [
      "UCconcurrencySyncChan001",
      "UCconcurrencySyncChan002",
      "UCconcurrencySyncChan003",
      "UCconcurrencySyncChan004",
    ];
    for (const id of channelIds) {
      await store.addChannel({ id, title: `Channel ${id.slice(-3)}` });
    }

    let currentActive = 0;
    let peakActive = 0;
    const client = new ObsidianHttpClient({
      maxUnderlyingInFlight: store.getSettings().maxConcurrentRequests,
      transport: async ({ url }) => {
        currentActive += 1;
        if (currentActive > peakActive) peakActive = currentActive;
        await new Promise((r) => setTimeout(r, 20));
        currentActive -= 1;
        const chId = new URL(url).searchParams.get("channel_id") ?? channelIds[0];
        return {
          status: 200,
          headers: {},
          text: `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>${chId}</yt:channelId>
  <title>Channel ${chId.slice(-3)}</title>
</feed>`,
        };
      },
    });

    let virtualNow = 1000;
    const limiter = new HostRateLimiter({
      maxConcurrentRequests: store.getSettings().maxConcurrentRequests,
      minHostRequestIntervalMs: store.getSettings().minHostRequestIntervalMs,
      now: () => virtualNow,
      sleep: async (ms) => {
        virtualNow += ms;
      },
    });
    const refresh = new RefreshService(store, client, limiter);

    expect(client.getMaxUnderlyingInFlight()).toBe(1);

    // Raise concurrency from 1 -> 4; HTTP in-flight ceiling must rise to 4 so requests aren't rejected
    await store.updateSettings({ maxConcurrentRequests: 4 });
    refresh.syncRateLimiterFromSettings();
    expect(client.getMaxUnderlyingInFlight()).toBe(4);

    const summary = await refresh.refreshAll();
    expect(summary.failed).toBe(0);
    expect(summary.succeeded).toBe(4);
    expect(peakActive).toBeGreaterThanOrEqual(2);
    expect(peakActive).toBeLessThanOrEqual(4);

    // Lower concurrency from 4 -> 2; ceiling tightens back to 2
    await store.updateSettings({ maxConcurrentRequests: 2 });
    refresh.syncRateLimiterFromSettings();
    expect(client.getMaxUnderlyingInFlight()).toBe(2);
  });
});
