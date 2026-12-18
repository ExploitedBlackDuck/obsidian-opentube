import { it } from "node:test";
import { expect } from "expect";
import { spyOn } from "jest-mock";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { previewSubscriptionsCsv, importSubscriptionsCsv } from "../src/storage/subscriptionsCsv";

const id = "UCdemoSystemsLab00000001";
const url = "https://www.youtube.com/channel/" + id;
const header = "\uFEFFChannel Id,Channel Url,Channel Title\r\n";
const row = `${id},${url},"Networking, ""Labs"""\r\n`;
const makeStore = () => new OpenTubeStore(new MemoryStorageAdapter());

it("previews without writes, skips invalid and duplicate rows and preserves titles", async () => {
  const store = makeStore();
  const raw = header + row + row + `${id},https://example.org,Other\nbad,,Title\n`;
  const p = previewSubscriptionsCsv(store, raw);
  expect([p.channels.size,p.duplicates,p.invalid]).toEqual([1,1,2]);
  expect(store.listChannels()).toHaveLength(0);
  expect(await importSubscriptionsCsv(store,raw)).toBe(1);
  await store.load();
  expect(store.getChannel(id)?.title).toBe('Networking, "Labs"');
  expect(await importSubscriptionsCsv(store,raw)).toBe(0);
});

it("rejects mismatched URLs and malformed input before writing", async () => {
  const store = makeStore();
  expect(previewSubscriptionsCsv(store, header + id + "," + url.slice(0,-1) + "2,x").invalid).toBe(1);
  await expect(importSubscriptionsCsv(store, header + row + '"oops')).rejects.toThrow();
  expect(() => previewSubscriptionsCsv(store,"a,b,c")).toThrow();
  expect(store.listChannels()).toHaveLength(0);
});

it("supports reordered columns and quoted line breaks", () => {
  const p = previewSubscriptionsCsv(makeStore(), 'Channel Title,Channel URL,Channel ID\n"Two\nlines",,' + id);
  expect(p.channels.size).toBe(1);
});

it("imports 500 subscriptions with one save", async () => {
  const adapter = new MemoryStorageAdapter();
  const save = spyOn(adapter,"save");
  const store = new OpenTubeStore(adapter);
  const raw = header + Array.from({length:500},(_,i) => "UC" + String(i).padStart(22,"0") + ",,Lab").join("\n");
  expect(await importSubscriptionsCsv(store,raw)).toBe(500);
  expect(save).toHaveBeenCalledTimes(1);
});
