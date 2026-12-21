import { it } from "node:test";
import { strict as assert } from "node:assert";
import { buildDemoLibraryData } from "../../src/demo/demoData";
import { exportLibraryJson, importLibraryJson, reviewBackup } from "../../src/storage/importExport";
import { MemoryStorageAdapter, OpenTubeStore } from "../../src/storage/store";
import { importSubscriptionsCsv } from "../../src/storage/subscriptionsCsv";

// Run separately from the parallel unit suite to bound peak memory.
it("restores 1,465 channels with 30 fictional videos each and repeats the merge", async () => {
  const source = new OpenTubeStore(new MemoryStorageAdapter());
  const csv = "\uFEFFChannel Id,Channel Url,Channel Title\r\n" +
    Array.from({length: 1465}, (_, i) => {
      const id = "UC" + String(i).padStart(22, "0");
      return `${id},http://www.youtube.com/channel/${id},"Lab, ${i}"`;
    }).join("\r\n");
  assert.equal(await importSubscriptionsCsv(source, csv), 1465);
  const data = source.getData();
  const template = Object.values(buildDemoLibraryData().videos)[0];
  let sequence = 0;
  for (const channel of Object.values(data.channels)) {
    for (let i = 0; i < 30; i++) {
      const id = String(++sequence).padStart(11, "0");
      data.videos[id] = {
        ...template, id, channelId: channel.id, channelTitle: channel.title,
        url: "https://www.youtube.com/watch?v=" + id,
        watchLater: i === 2, watchStatus: i === 1 ? "watched" : "new",
        description: "Demo data. ".repeat(25),
      };
    }
  }
  const backup = exportLibraryJson(data);
  const target = new OpenTubeStore(new MemoryStorageAdapter());
  const first = reviewBackup(target, backup);
  assert.deepEqual(first.counts, {channels: 1465, videos: 43950, conflicts: 0});
  const result = await importLibraryJson(target, backup, {validatePreview: first.validate});
  assert.equal(result.videosAdded, 43950);
  await target.load();
  const repeat = reviewBackup(target, backup);
  assert.deepEqual(repeat.counts, {channels: 0, videos: 0, conflicts: 0});
  const merged = await importLibraryJson(target, backup, {validatePreview: repeat.validate});
  assert.equal(merged.videosSkippedDuplicate, 43950);
  await target.load();
  assert.equal(target.listChannels().length, 1465);
  assert.equal(target.listVideos().length, 43950);
  for (const video of target.listVideos()) {
    const original = data.videos[video.id];
    assert.equal(video.channelId, original.channelId);
    assert.equal(video.watchLater, original.watchLater);
    assert.equal(video.watchStatus, original.watchStatus);
  }
  console.log("Backup bytes", Buffer.byteLength(backup), "Peak RSS MiB", Math.ceil(process.resourceUsage().maxRSS / 1024));
});
