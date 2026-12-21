// Opt-in offline benchmark. Run each size separately to isolate peak memory.
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { computeLibraryCounts, queryVideos } from "../../src/services/queryService";
import { OpenTubeStore } from "../../src/storage/store";
import { exportLibraryJson, importLibraryJson, reviewBackup } from "../../src/storage/importExport";

const count = Number(process.argv[2]);
assert([100000,250000,500000].includes(count), "Choose 100000, 250000 or 500000");
const channel = (i: number) => "UC" + String(i % 1000).padStart(22,"0");
const video = (i: number) => "v" + String(i).padStart(10,"0");
function fixture() {
  const channels = Object.fromEntries(Array.from({length:1000},(_,i) =>
    [channel(i), {id: channel(i), title: "Lab " + i}]));
  const videos: Record<string,unknown> = {};
  for (let i=0; i<count; i++) {
    const stamp = new Date(Date.UTC(2026,0,1) - (i*7919 % count)*60000).toISOString();
    videos[video(i)] = {
      id: video(i), channelId: channel(i), channelTitle: "Lab " + (i%1000),
      title: "Lesson " + i, description: "Offline sample. ".repeat(12),
      publishedAt: stamp, discoveredAt: stamp, lastSeenInFeedAt: stamp,
      watchLater: i%7 === 0, watchStatus: i%3 === 0 ? "watched" : "new",
    };
  }
  return {channels,videos};
}
async function run() {
  const dir = mkdtempSync(join(tmpdir(),"ot-capacity-"));
  const file = join(dir,"data.json");
  let start = performance.now();
  function report(stage: string) {
    console.log(count,stage,Math.round(performance.now()-start),"ms",Math.ceil(process.resourceUsage().maxRSS/1024),"MiB peak");
    start = performance.now();
  }
  try {
    writeFileSync(file,JSON.stringify(fixture()));
    report("generate");
    const store = new OpenTubeStore({
      load: async () => JSON.parse(readFileSync(file,"utf8")) as unknown,
      save: async data => writeFileSync(file,JSON.stringify(data)),
    });
    await store.load();
    report("load");
    const counts = computeLibraryCounts(store.getData());
    assert.equal(counts.all,count);
    assert.equal(counts.watchLater,Math.ceil(count/7));
    report("counts");
    const all = queryVideos(store.getData(),{sidebarSection:"all",sortOrder:"newest"});
    assert.equal(all.length,count);
    assert.equal(all[0].id,video(0));
    for (let i=1;i<count;i++) assert(all[i-1].publishedAt >= all[i].publishedAt);
    report("sort and verify");
    const last = video(count-1);
    assert.deepEqual(queryVideos(store.getData(),{sidebarSection:"all",search:last}).map(v=>v.id),[last]);
    report("search");
    assert.equal(store.getVideo(last)?.watchLater,false);
    await store.toggleWatchLater(last,true);
    await store.flushSave();
    report("save");
    await store.load();
    assert.equal(store.getVideo(last)?.watchLater,true);
    assert.equal(store.listVideos().length,count);
    report("reload");
    if (process.argv.includes("--backup")) {
      const raw = exportLibraryJson(store.getData());
      console.log("Backup bytes",Buffer.byteLength(raw));
      report("export");
      const restored = join(dir,"restored.json");
      const dest = new OpenTubeStore({
        load: async () => JSON.parse(readFileSync(restored,"utf8")) as unknown,
        save: async data => writeFileSync(restored,JSON.stringify(data)),
      });
      const preview = reviewBackup(dest,raw);
      assert.equal(preview.counts.videos,count);
      report("preview");
      const result = await importLibraryJson(dest,raw,{validatePreview:preview.validate});
      assert.equal(result.videosAdded,count);
      assert.equal(result.channelsAdded,1000);
      await dest.load();
      assert.equal(dest.listVideos().length,count);
      for (let i=0; i<count; i++) {
        const saved = dest.getVideo(video(i));
        assert.equal(saved?.channelId,channel(i));
        assert.equal(saved?.watchStatus,i%3 === 0 ? "watched" : "new");
        assert.equal(saved?.watchLater,i%7 === 0 || i === count-1);
      }
      report("restore and reload");
    }
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}
void run().catch(error => {console.error(error); process.exitCode=1;});
