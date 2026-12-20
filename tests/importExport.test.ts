import { describe, it } from "node:test";
import { expect } from "expect";
import { spyOn } from "jest-mock";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import {
  exportLibraryJson,
  exportSubscriptionsOpml,
  importLibraryJson,
  importSubscriptionsOpml,
  previewSubscriptionsOpml,
} from "../src/storage/importExport";
import { buildDemoLibraryData } from "../src/demo/demoData";

describe("Import & Export (JSON & OPML 2.0)", () => {
  it("round-trips full library via JSON and preserves existing local watch status on merge", async () => {
    const sourceAdapter = new MemoryStorageAdapter(buildDemoLibraryData());
    const sourceStore = new OpenTubeStore(sourceAdapter);
    await sourceStore.load();

    const exportedJson = exportLibraryJson(sourceStore.getData());

    // Target store starts with one overlapping video already marked "watched"
    const targetStore = new OpenTubeStore(new MemoryStorageAdapter());
    await targetStore.load();
    await targetStore.addChannel({
      id: "UCdemoSystemsLab00000001",
      title: "Northstar Systems Lab (Demo)",
    });
    await targetStore.mergeFeedEntries(
      "UCdemoSystemsLab00000001",
      [
        {
          videoId: "dSysVid0001",
          channelId: "UCdemoSystemsLab00000001",
          channelTitle: "Northstar Systems Lab (Demo)",
          title: "Existing Video",
          url: "https://www.youtube.com/watch?v=dSysVid0001",
          description: "",
          publishedAt: "2026-11-24T09:15:00.000Z",
        },
      ],
      "2026-11-24T12:00:00Z",
    );
    await targetStore.setVideoStatus("dSysVid0001", "watched");

    const res = await importLibraryJson(targetStore, exportedJson, {
      overwriteExistingStatus: false,
    });

    expect(res.channelsAdded).toBe(3); // 1 already existed
    expect(res.videosSkippedDuplicate).toBe(1);
    expect(targetStore.listChannels()).toHaveLength(4);
    expect(targetStore.listVideos()).toHaveLength(11);
    // Preserved local "watched" status instead of overwriting with backup's "new"
    expect(targetStore.getVideo("dSysVid0001")?.watchStatus).toBe("watched");
  });

  it("exports and imports OPML 2.0 with nested collections while rejecting non-YouTube feeds", async () => {
    const sourceStore = new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
    await sourceStore.load();

    const opml = exportSubscriptionsOpml(sourceStore.getData());
    expect(opml).toContain('<opml version="2.0">');
    expect(opml).toContain("Systems &amp; Compilers");

    // Inject an untrusted non-YouTube feed outline to verify strict security filtering
    const opmlWithUntrusted = opml.replace(
      "</body>",
      '    <outline type="rss" text="Untrusted Blog" xmlUrl="https://evil.example.com/rss.xml" />\n  </body>',
    );

    const targetStore = new OpenTubeStore(new MemoryStorageAdapter());
    await targetStore.load();

    const res = await importSubscriptionsOpml(targetStore, opmlWithUntrusted);
    expect(res.channelsAdded).toBe(4);
    expect(res.collectionsAdded).toBe(4);
    expect(res.invalidOutlinesSkipped).toBe(1);

    const sysCh = targetStore.getChannel("UCdemoSystemsLab00000001")!;
    expect(targetStore.getCollectionPath(sysCh.collectionId)).toBe(
      "Engineering/Systems & Compilers",
    );

    // Re-importing the same OPML skips duplicates cleanly
    const res2 = await importSubscriptionsOpml(targetStore, opml);
    expect(res2.channelsAdded).toBe(0);
    expect(res2.channelsSkippedDuplicate).toBe(4);
  });
});

it("keeps existing channel assignments on OPML reimport", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  const folder = await store.createCollection("Personal", null);
  const id = "UCdemoSystemsLab00000001";
  await store.addChannel({ id, title: "My label", collectionId: folder.id });
  const result = await importSubscriptionsOpml(store,
    `<opml><body><outline xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${id}"/></body></opml>`);
  expect(result.channelsSkippedDuplicate).toBe(1);
  expect(store.getChannel(id)?.collectionId).toBe(folder.id);
});

it("clears only matching new videos and preserves status after restart", async () => {
  const adapter = new MemoryStorageAdapter(buildDemoLibraryData());
  const store = new OpenTubeStore(adapter);
  await store.load();
  const [one, two] = store.listVideos().filter(v => v.watchStatus === "new");
  const watched = store.listVideos().find(v => v.watchStatus === "watched")!;
  expect(await store.markNewAsUnwatched(new Set())).toBe(0);
  expect(await store.markNewAsUnwatched(new Set([one.id, watched.id]))).toBe(1);
  await store.load();
  expect(store.getVideo(one.id)?.watchStatus).toBe("unwatched");
  expect(store.getVideo(two.id)?.watchStatus).toBe("new");
  expect(store.getVideo(watched.id)?.watchStatus).toBe("watched");
});

import {previewBackup, reviewBackup, StaleBackupPreview} from "../src/storage/importExport";
it("rejects unrelated, truncated, future and damaged backups before writing",async()=>{
  const store = new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
  await store.load();
  const before = JSON.stringify(store.getData());
  const broken = buildDemoLibraryData();
  broken.videos.dOptVid0001.id="wrong";
  for(const raw of ["{}", "{", '{"schemaVersion":99}',exportLibraryJson(broken), '{"schemaVersion":1,"videos":{}}']) {
    await expect(importLibraryJson(store,raw)).rejects.toThrow();
    expect(JSON.stringify(store.getData())).toBe(before);
  }
});
it("previews conflicts without writes and restores a backup after restart",async()=>{
  const data=buildDemoLibraryData();
  const raw=exportLibraryJson(data);
  const store=new OpenTubeStore(new MemoryStorageAdapter());
  expect(previewBackup(store,raw)).toEqual({channels:4,videos:11,conflicts:0});
  expect(store.listVideos()).toHaveLength(0);
  await importLibraryJson(store,raw);
  await store.load();
  await store.toggleWatchLater("dOptVid0001");
  expect(previewBackup(store,raw).conflicts).toBe(1);
  await importLibraryJson(store,raw,{overwriteExistingStatus:true});
  await store.load();
  expect(previewBackup(store,raw).conflicts).toBe(0);
});

it("previews OPML without writes, then saves once and skips repeated imports", async () => {
  const adapter = new MemoryStorageAdapter();
  const store = new OpenTubeStore(adapter);
  await store.load();
  const save = spyOn(adapter, "save");
  const id = "UCdemoSystemsLab00000001";
  const item = `<outline text="Systems" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${id}"/>`;
  const xml = `<opml><body><outline text="Lab">${item}${item}<outline xmlUrl="https://example.com/"/></outline></body></opml>`;
  const preview = previewSubscriptionsOpml(store, xml);
  expect(preview.result).toEqual({ channelsAdded:1, collectionsAdded:1, channelsSkippedDuplicate:1, invalidOutlinesSkipped:1 });
  expect(preview.channels.get(id)?.title).toBe("Systems");
  expect(store.listCollections()).toHaveLength(0);
  expect(store.getChannel(id)).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
  expect(await importSubscriptionsOpml(store, xml)).toEqual(preview.result);
  expect(store.getCollectionPath(store.getChannel(id)!.collectionId)).toBe("Lab");
  expect((await importSubscriptionsOpml(store, xml)).channelsSkippedDuplicate).toBe(2);
  expect(save).toHaveBeenCalledTimes(1);
});

it("rejects truncated OPML without saving a partial folder tree", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  for (const end of ["", "</body></opml>"]) {
    await expect(importSubscriptionsOpml(store, '<opml><body><outline text="Partial">' + end)).rejects.toThrow();
    expect(store.listCollections()).toHaveLength(0);
  }
});

it("rejects a different conflict even when the total remains unchanged",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
  await store.load();
  const raw=exportLibraryJson(store.getData());
  await store.toggleWatchLater("dSysVid0001");
  const review=reviewBackup(store,raw);
  await store.toggleWatchLater("dSysVid0001");
  await store.toggleWatchLater("dOptVid0001");
  expect(previewBackup(store,raw)).toEqual(review.counts);
  const before=structuredClone(store.getData());
  await expect(importLibraryJson(store,raw,{overwriteExistingStatus:true,validatePreview:review.validate}))
    .rejects.toThrow(StaleBackupPreview);
  expect(store.getData()).toEqual(before);
});

it("rechecks viewing changes made while the recovery copy is being written",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
  await store.load();
  const raw=exportLibraryJson(store.getData());
  const review=reviewBackup(store,raw);
  const id="dSysVid0001";
  const before=store.getVideo(id)!.watchLater;
  spyOn(store,"checkpoint").mockImplementationOnce(async()=>{await store.toggleWatchLater(id);});
  await expect(importLibraryJson(store,raw,{overwriteExistingStatus:true,validatePreview:review.validate}))
    .rejects.toThrow(StaleBackupPreview);
  expect(store.getVideo(id)!.watchLater).toBe(!before);
});
