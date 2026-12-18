import { it } from "node:test";
import { expect } from "expect";
import { fn } from "jest-mock";
import OpenTubePlugin from "../src/main";
import { validateThumbnailUrl, validateYouTubeFetchUrl } from "../src/security/urlValidator";
import { ObsidianHttpClient } from "../src/network/httpClient";
import { parseYouTubeAtomFeed } from "../src/network/atomFeedParser";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { importSubscriptionsOpml } from "../src/storage/importExport";
import { previewSubscriptionsCsv } from "../src/storage/subscriptionsCsv";

const feed = "https://www.youtube.com/feeds/videos.xml?channel_id=UCdemoSystemsLab00000001";

it("keeps a single identifier on outbound feeds and no tracking on lookups", () => {
  for (const url of [feed + "&channel_id=UCdemoSystemsLab00000001", feed + "&extra=1",
    feed + "#fragment","https://www.youtube.com/@Test?other=1"]) {
    expect(() => validateYouTubeFetchUrl(url)).toThrow();
  }
  expect(validateYouTubeFetchUrl(feed).href).toBe(feed);
});

it("passes only safe cache validators on feed calls",async () => {
  const calls: Record<string,string>[] = [];
  const client = new ObsidianHttpClient({transport: async req => {
    calls.push(req.headers);
    return {status:200};
  }});
  const headers = {"If-None-Match":'"ok"', "If-Modified-Since":"bad\r\nheader", Cookie:"private", Authorization:"secret"};
  await client.get(feed,{headers});
  await client.get("https://www.youtube.com/@Test",{headers});
  expect(calls[0]["If-None-Match"]).toBe('"ok"');
  expect(calls[1]["If-None-Match"]).toBeUndefined();
  for (const call of calls) {
    expect(Object.keys(call)).not.toContain("Cookie");
    expect(Object.keys(call)).not.toContain("Authorization");
    expect(Object.keys(call)).not.toContain("If-Modified-Since");
  }
});

it("binds remote images to the video and strips query and fragment data", () => {
  const url = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg";
  expect(validateThumbnailUrl(url+"?extra=1#test","dQw4w9WgXcQ")).toBe(url);
  expect(validateThumbnailUrl(url,"12345678901")).toBeUndefined();
  expect(validateThumbnailUrl("https://i.ytimg.com/other")).toBeUndefined();
});

it("rejects oversized feeds and subscription imports before processing", () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  expect(()=>parseYouTubeAtomFeed("<feed>"+" ".repeat(4_000_000)+"</feed>")).toThrow("parsing limit");
  expect(()=>previewSubscriptionsCsv(store,"x".repeat(8_000_001))).toThrow("parsing limit");
});

it("rejects excessive nesting without changing the local library", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  const xml = "<opml><body>" + '<outline text="Folder">'.repeat(65) + "</outline>".repeat(65) + "</body></opml>";
  await expect(importSubscriptionsOpml(store,xml)).rejects.toThrow("64 levels");
  expect(store.listCollections()).toHaveLength(0);
});

it("activates an existing dashboard in a workspace without revealLeaf",async () => {
  const leaf = {};
  const workspace = {getLeavesOfType:()=>[leaf],setActiveLeaf:fn()};
  await OpenTubePlugin.prototype.activateDashboardView.call({app:{workspace}} as unknown as OpenTubePlugin);
  expect(workspace.setActiveLeaf).toHaveBeenCalledWith(leaf,{focus:true});
});

it("awaits the current workspace reveal operation",async () => {
  const leaf = {};
  let completed = false;
  const workspace = {getLeavesOfType:()=>[leaf],revealLeaf:async () => {
    await new Promise(resolve=>setTimeout(resolve,1));
    completed = true;
  }};
  await OpenTubePlugin.prototype.activateDashboardView.call({app:{workspace}} as unknown as OpenTubePlugin);
  expect(completed).toBe(true);
});
