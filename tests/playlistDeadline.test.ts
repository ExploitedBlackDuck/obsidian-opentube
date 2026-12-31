import { it } from "node:test";
import assert from "node:assert/strict";
import { Activity } from "../src/network/activity";
import { playlistTransport } from "../src/network/playlistTransport";

const url = "https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D";

it("doesn't dispatch a queued request after its preview closes", async () => {
  const controller = new AbortController();
  let sent = false;
  const request = playlistTransport(controller.signal, new Activity(), async () => {
    sent = true;
    return { status: 200, text: "late response" };
  });
  const pending = request(url);
  controller.abort();
  await assert.rejects(pending, { code: "cancelled" });
  assert.equal(sent, false);
});

it("rejects a late response even if the event loop hasn't run the deadline timer", async () => {
  let clock = 0;
  const request = playlistTransport(new AbortController().signal, new Activity(), async () => {
    clock += 60;
    return { status: 200, text: "OK" };
  }, { now: () => clock, requestTimeoutMs: 80, totalTimeoutMs: 100 });
  assert.equal(await request(url), "OK");
  await assert.rejects(request("https://www.youtube.com/youtubei/v1/browse", "{}"), { code: "transport_timeout" });
});
