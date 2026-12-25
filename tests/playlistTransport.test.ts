import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Activity } from "../src/network/activity";
import {
  getActivePlaylistRequestCount,
  playlistTransport,
  resetPlaylistTransportState,
} from "../src/network/playlistTransport";
import { PlaylistImportError } from "../src/services/courseRules";

const PAGE_URL = "https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D";
const NEXT_URL = "https://www.youtube.com/youtubei/v1/browse";

describe("playlistTransport", () => {
  it("only sends public playlist and continuation requests to fixed URLs", async () => {
    resetPlaylistTransportState();
    const controller = new AbortController();
    const calls: unknown[] = [];
    const request = playlistTransport(
      controller.signal,
      new Activity(),
      async (params) => {
        calls.push(params);
        return { status: 200, text: "OK" };
      },
    );

    for (const url of [
      `${PAGE_URL}&si=extra`,
      PAGE_URL.replace("www.youtube.com", "example.org"),
      NEXT_URL,
    ]) {
      await assert.rejects(request(url));
    }
    await assert.rejects(request(PAGE_URL, "{}"));
    await request(PAGE_URL);
    await request(NEXT_URL, "{}");
    controller.abort();
    await assert.rejects(request(PAGE_URL), /Import cancelled\./);

    const headers = { "Accept-Language": "en-US,en;q=0.9" };
    assert.deepEqual(calls, [
      { url: PAGE_URL, method: "GET", headers, throw: false },
      {
        url: NEXT_URL,
        method: "POST",
        headers,
        throw: false,
        contentType: "application/json",
        body: "{}",
      },
    ]);
  });

  it("enforces per-request and total deadlines, unblocks immediately on abort, and recovers stalled in-flight slots cleanly", async () => {
    resetPlaylistTransportState();
    let clock = 1000;
    const now = () => clock;

    // 1. Per-request deadline expires on a hung socket
    const hungResolvers: Array<() => void> = [];
    const hungSend = () =>
      new Promise<{ status: number; text: string }>((resolve) => {
        hungResolvers.push(() => resolve({ status: 200, text: "late" }));
      });

    const reqTimeoutTransport = playlistTransport(
      new AbortController().signal,
      new Activity(),
      hungSend,
      {
        requestTimeoutMs: 25,
        totalTimeoutMs: 500,
        stallRecoveryMs: 200,
        maxInFlight: 2,
        now,
      },
    );

    await assert.rejects(
      reqTimeoutTransport(PAGE_URL),
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "transport_timeout",
    );
    assert.equal(getActivePlaylistRequestCount(clock), 1);

    // 2. Abort unblocks immediately even while underlying requestUrl never resolves
    const abortCtrl = new AbortController();
    const cancelTransport = playlistTransport(
      abortCtrl.signal,
      new Activity(),
      hungSend,
      {
        requestTimeoutMs: 5000,
        totalTimeoutMs: 10000,
        stallRecoveryMs: 200,
        maxInFlight: 2,
        now,
      },
    );
    const inFlightCancel = cancelTransport(PAGE_URL);
    await Promise.resolve(); // Let the native request start before cancelling it.
    abortCtrl.abort();
    await assert.rejects(
      inFlightCancel,
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "cancelled",
    );
    assert.equal(getActivePlaylistRequestCount(clock), 2);

    // 3. While both abandoned sockets are within stallRecoveryMs, maxInFlight (2) blocks saturation
    const blockedTransport = playlistTransport(
      new AbortController().signal,
      new Activity(),
      async () => ({ status: 200, text: "ok" }),
      {
        requestTimeoutMs: 100,
        totalTimeoutMs: 500,
        stallRecoveryMs: 200,
        maxInFlight: 2,
        now,
      },
    );
    await assert.rejects(
      blockedTransport(PAGE_URL),
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "transport_busy",
    );

    // 4. Advancing clock past stallRecoveryMs reclaims permanently stalled slots; late zombie settlement is idempotent
    clock += 250;
    assert.equal(getActivePlaylistRequestCount(clock), 0);
    assert.equal(await blockedTransport(PAGE_URL), "ok");
    for (const settle of hungResolvers) settle();
    await new Promise<void>((r) => setImmediate(r));
    assert.equal(getActivePlaylistRequestCount(clock), 0);

    // 5. Total session deadline caps multi-page sessions even when each individual call is fast
    const sessionTransport = playlistTransport(
      new AbortController().signal,
      new Activity(),
      async () => {
        clock += 45;
        return { status: 200, text: "page" };
      },
      {
        requestTimeoutMs: 100,
        totalTimeoutMs: 100,
        stallRecoveryMs: 200,
        now,
      },
    );
    assert.equal(await sessionTransport(PAGE_URL), "page");
    assert.equal(await sessionTransport(NEXT_URL, "{}"), "page");
    // Third call crosses totalTimeoutMs (45 + 45 + 45 = 135 >= 100)
    await assert.rejects(
      sessionTransport(NEXT_URL, "{}"),
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "transport_timeout",
    );
  });
});
