import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

it("checks positions before simplifying local playlist exports and preserves repeated lessons", () => {
  const cwd = mkdtempSync(join(tmpdir(), "ot-export-"));
  const id = "PL49CF3715CB9EF31D";
  const path = join(cwd, id + ".json");
  const script = pathToFileURL(resolve("scripts/prepare-course.mjs")).href;
  // Replace only the child process in this isolated CLI invocation. No yt-dlp or network needed.
  const run = (last: number) => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import cp from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
    cp.execFileSync = () => JSON.stringify({
      id: "${id}", playlist_count: 2,
      entries: [1, ${last}].map(playlist_index => ({id:"00000000001", playlist_index}))
    });
    syncBuiltinESMExports();
    process.argv[2] = "https://www.youtube.com/playlist?list=${id}";
    await import(${JSON.stringify(script)});
  `], { cwd, encoding: "utf8" });
  try {
    const skipped = run(3);
    assert.equal(skipped.status, 1);
    assert.match(skipped.stderr, /position/i);
    assert.equal(existsSync(path), false);
    const complete = run(2);
    assert.equal(complete.status, 0, complete.stderr);
    assert.equal(JSON.parse(readFileSync(path, "utf8")).entries.length, 2);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
