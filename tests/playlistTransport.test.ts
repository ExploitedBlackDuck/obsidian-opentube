import {it} from "node:test";
import assert from "node:assert/strict";
import {Activity} from "../src/network/activity";
import {playlistTransport} from "../src/network/playlistTransport";

it("only sends public playlist and continuation requests to fixed URLs", async () => {
  const controller = new AbortController();
  const calls: unknown[] = [];
  const request = playlistTransport(controller.signal, new Activity(), async params => {
    calls.push(params);
    return {status:200,text:"OK"};
  });
  const page = "https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D";
  const next = "https://www.youtube.com/youtubei/v1/browse";
  for (const url of [page+"&si=extra",page.replace("www.youtube.com","example.org"),next])
    await assert.rejects(request(url));
  await assert.rejects(request(page,"{}"));
  await request(page);
  await request(next,"{}");
  controller.abort();
  await assert.rejects(request(page));
  const headers = {"Accept-Language":"en-US,en;q=0.9"};
  assert.deepEqual(calls, [
    {url:page,method:"GET",headers,throw:false},
    {url:next,method:"POST",headers,throw:false,contentType:"application/json",body:"{}"}
  ]);
});
