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

it("previews and restores 1,465 Takeout rows with HTTP channel links", async () => {
  const adapter = new MemoryStorageAdapter();
  const store = new OpenTubeStore(adapter);
  const csv = header + Array.from({length:1465}, (_,i) => {
    const key = "UC" + String(i).padStart(22,"0");
    return `${key},http://www.youtube.com/channel/${key},"Lab, ${i}"`;
  }).join("\r\n");
  const preview = previewSubscriptionsCsv(store,csv);
  expect([preview.channels.size,preview.duplicates,preview.invalid]).toEqual([1465,0,0]);
  expect(store.listChannels()).toHaveLength(0);
  expect(await importSubscriptionsCsv(store,csv)).toBe(1465);
  const restored = new OpenTubeStore(adapter);
  await restored.load();
  const again = previewSubscriptionsCsv(restored,csv);
  expect([again.channels.size,again.duplicates,again.invalid]).toEqual([0,1465,0]);
});

it("counts rejected rows without revealing private channel details", () => {
  const links = ["http://www.youtube.com.evil.example/channel/" + id,
    "http://user@www.youtube.com/channel/" + id, "http://www.youtube.com/channel/" + id.slice(0,-1) + "2",
    "http://www.youtube.com:444/channel/" + id];
  const raw = header + "bad,,Private\nshort,row\n" + links.map(link => id + "," + link + ",Private").join("\n");
  const p = previewSubscriptionsCsv(makeStore(),raw);
  expect(p.channels.size).toBe(0);
  expect(p.invalid).toBe(6);
  expect(p.reasons).toEqual({columns:1,ids:1,urls:4});
});
