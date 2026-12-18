import { it } from "node:test";
import { expect } from "expect";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDemoLibraryData } from "../src/demo/demoData";
import { exportLibraryJson, importLibraryJson, previewBackup } from "../src/storage/importExport";
import { OpenTubeStore } from "../src/storage/store";

for (const overwriteExistingStatus of [false, true]) {
  it(`restores a backup on disk and persists the conflict choice (overwrite=${overwriteExistingStatus})`, async t => {
    const dir = await mkdtemp(join(tmpdir(), "opentube-restore-"));
    t.after(() => rm(dir, {recursive: true, force: true}));
    async function open(file: string) {
      const store = new OpenTubeStore({
        load: async () => JSON.parse(await readFile(file, "utf8")),
        save: data => writeFile(file, JSON.stringify(data)),
      });
      await store.load();
      return store;
    }
    const source = join(dir, "source.json");
    const backup = join(dir, "backup.json");
    const target = join(dir, "destination.json");
    const original = JSON.stringify(buildDemoLibraryData());
    await writeFile(source, original);
    await writeFile(target, "null");
    const library = await open(source);
    await writeFile(backup, exportLibraryJson(library.getData(), {includeSettings:false}));
    const raw = await readFile(backup, "utf8");
    const dest = await open(target);
    expect(previewBackup(dest, raw)).toEqual({channels:4, videos:11, conflicts:0});
    await importLibraryJson(dest, raw);
    const id = "dSysVid0001";
    await dest.setVideoStatus(id, "watched");
    await dest.toggleWatchLater(id);
    const before = await open(target);
    expect(previewBackup(before, raw)).toEqual({channels:0, videos:0, conflicts:1});
    await importLibraryJson(before, raw, {overwriteExistingStatus});
    const after = await open(target);
    expect(after.listChannels()).toHaveLength(4);
    expect(after.listCollections()).toHaveLength(4);
    expect(after.listVideos()).toHaveLength(11);
    const expected = (overwriteExistingStatus ? library : dest).getVideo(id)!;
    expect(after.getVideo(id)).toMatchObject({watchStatus:expected.watchStatus, watchLater:expected.watchLater});
    expect(await readFile(source, "utf8")).toBe(original);
    expect(await readFile(backup, "utf8")).toBe(raw);
  });
}
