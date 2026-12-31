import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDemoLibraryData } from "../src/demo/demoData";
import {
  MemoryVaultAdapter,
  NoteService,
  timestampNote,
} from "../src/services/noteService";
import { DEFAULT_SETTINGS, type VideoItem } from "../src/types/models";

function unquoteYaml(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
}

interface ParsedFrontmatter {
  rawFrontmatter: string;
  body: string;
  scalars: Map<string, string>;
  lists: Map<string, string[]>;
}

/**
 * Validates that frontmatter is a single well-formed YAML mapping with no
 * duplicate top-level keys, no orphaned sequence items after scalar keys, and
 * consistent indentation within each block sequence.
 */
function parseFrontmatterStructure(markdown: string): ParsedFrontmatter {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const fmMatch = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(normalized);
  assert.ok(fmMatch, "Expected valid opening and closing YAML frontmatter delimiters");

  const rawFrontmatter = fmMatch[1];
  const body = fmMatch[2];
  const scalars = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const seenKeys = new Set<string>();

  let currentListKey: string | null = null;
  let currentListIndent: string | null = null;

  for (const line of rawFrontmatter.split("\n")) {
    if (!line.trim() || /^\s*#/.test(line)) continue;

    const keyMatch = /^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/.exec(line);
    if (keyMatch) {
      const key = keyMatch[1];
      const rest = keyMatch[2].trim();
      assert.equal(
        seenKeys.has(key),
        false,
        `Duplicate top-level frontmatter key "${key}" in:\n${rawFrontmatter}`,
      );
      seenKeys.add(key);

      if (rest === "") {
        currentListKey = key;
        currentListIndent = null;
        lists.set(key, []);
      } else if (rest.startsWith("[") && rest.endsWith("]")) {
        currentListKey = null;
        currentListIndent = null;
        const inner = rest.slice(1, -1).trim();
        const items = inner
          ? inner
              .split(",")
              .map((part) => unquoteYaml(part))
              .filter((part) => part.length > 0)
          : [];
        lists.set(key, items);
      } else {
        currentListKey = null;
        currentListIndent = null;
        scalars.set(key, unquoteYaml(rest));
      }
      continue;
    }

    const seqMatch = /^([ \t]*)-\s*(.*)$/.exec(line);
    if (seqMatch) {
      assert.ok(
        currentListKey !== null,
        `Orphaned YAML sequence item "${line}" not attached to a list key in:\n${rawFrontmatter}`,
      );
      const indent = seqMatch[1];
      if (currentListIndent === null) {
        currentListIndent = indent;
      } else {
        assert.equal(
          indent,
          currentListIndent,
          `Mixed sequence indentation under "${currentListKey}" on "${line}" in:\n${rawFrontmatter}`,
        );
      }
      lists.get(currentListKey)!.push(unquoteYaml(seqMatch[2]));
      continue;
    }

    assert.fail(`Unexpected or malformed frontmatter line "${line}" in:\n${rawFrontmatter}`);
  }

  return { rawFrontmatter, body, scalars, lists };
}

function makeFreshVideo(id: "dSysVid0001" | "dSysVid0002" = "dSysVid0001"): VideoItem {
  const demo = buildDemoLibraryData().videos[id];
  return { ...demo, notePath: undefined };
}

describe("OpenTube beta.10.3 note integrity regressions", () => {
  it("merges column-zero tags and collections cleanly without orphaned YAML items or losing custom properties", async () => {
    const vault = new MemoryVaultAdapter();
    const service = new NoteService(vault);
    const video = makeFreshVideo("dSysVid0001");

    const created = await service.createOrUpdateVideoNote(
      video,
      undefined,
      ["Engineering/Systems", "Local-First Software"],
      DEFAULT_SETTINGS,
      "Initial study observation",
    );
    assert.equal(created.created, true);

    // Simulate an external YAML formatter / manual edit writing valid column-zero sequences
    // for both managed (`collections`, `tags`) and custom (`aliases`) properties.
    const columnZeroMarkdown = [
      "---",
      "type: youtube-video",
      `video_id: "${video.id}"`,
      `title: "${video.title}"`,
      `channel: "${video.channelTitle}"`,
      `channel_id: "${video.channelId}"`,
      `url: "${video.url}"`,
      "published: 2026-11-24",
      `published_at: "${video.publishedAt}"`,
      "status: new",
      "watch_later: true",
      'collection: "Engineering/Systems"',
      "collections:",
      '- "Engineering/Systems"',
      '- "Old Stale Collection"',
      "rating: 5",
      "aliases:",
      '- "Ring Buffers"',
      '- "SPSC Queue"',
      "tags:",
      "- opentube",
      "- youtube",
      "- opentube/engineering/systems",
      'course_week: "Week 4"',
      "---",
      "",
      "# Custom Study Heading",
      "",
      "Existing paragraph must remain untouched.",
      "",
    ].join("\n");
    await vault.modify(created.path, columnZeroMarkdown);

    const linked: VideoItem = {
      ...video,
      notePath: created.path,
      watchStatus: "watching",
      watchLater: false,
    };
    const updated = await service.createOrUpdateVideoNote(
      linked,
      undefined,
      ["Science & Design", "Bench Archive"],
      DEFAULT_SETTINGS,
      "Appended after column-zero frontmatter",
    );
    assert.equal(updated.path, created.path);
    assert.equal(updated.created, false);

    const afterMulti = parseFrontmatterStructure(await vault.read(created.path));
    assert.equal(afterMulti.scalars.get("type"), "youtube-video");
    assert.equal(afterMulti.scalars.get("video_id"), video.id);
    assert.equal(afterMulti.scalars.get("status"), "watching");
    assert.equal(afterMulti.scalars.get("watch_later"), "false");
    assert.equal(afterMulti.scalars.get("collection"), "Science & Design");
    assert.deepEqual(afterMulti.lists.get("collections"), [
      "Science & Design",
      "Bench Archive",
    ]);
    assert.equal(afterMulti.rawFrontmatter.includes("Old Stale Collection"), false);
    assert.equal(afterMulti.scalars.get("rating"), "5");
    assert.equal(afterMulti.scalars.get("course_week"), "Week 4");
    assert.deepEqual(afterMulti.lists.get("aliases"), ["Ring Buffers", "SPSC Queue"]);

    const multiTags = afterMulti.lists.get("tags") ?? [];
    for (const requiredTag of [
      "opentube",
      "youtube",
      "opentube/science-design",
      "opentube/bench-archive",
    ]) {
      assert.equal(
        multiTags.includes(requiredTag),
        true,
        `Expected tag "${requiredTag}" in ${JSON.stringify(multiTags)}`,
      );
    }
    assert.match(afterMulti.body, /# Custom Study Heading/);
    assert.match(afterMulti.body, /Existing paragraph must remain untouched\./);
    assert.match(afterMulti.body, /Appended after column-zero frontmatter/);

    // Re-format `collections` at column zero again, then drop from 2 collections to 0 collections
    // to ensure old column-zero collection items are completely removed rather than orphaned.
    const rewrittenZeroCol = (await vault.read(created.path)).replace(
      /collections:\n(?:[ \t]*-[ \t]+.*\n)+/,
      'collections:\n- "Science & Design"\n- "Bench Archive"\n',
    );
    await vault.modify(created.path, rewrittenZeroCol);

    await service.createOrUpdateVideoNote(
      { ...linked, watchStatus: "watched" },
      undefined,
      [],
      DEFAULT_SETTINGS,
    );
    const afterClearedCols = parseFrontmatterStructure(await vault.read(created.path));
    assert.equal(afterClearedCols.scalars.get("collection"), "");
    assert.equal(afterClearedCols.lists.has("collections"), false);
    assert.equal(afterClearedCols.rawFrontmatter.includes("Bench Archive"), false);
    assert.equal(afterClearedCols.scalars.get("rating"), "5");
    assert.deepEqual(afterClearedCols.lists.get("aliases"), ["Ring Buffers", "SPSC Queue"]);
  });

  it("preserves personal tags across indented, column-zero, and inline YAML formats without duplication", async () => {
    const vault = new MemoryVaultAdapter();
    const service = new NoteService(vault);
    const video = makeFreshVideo("dSysVid0001");

    const created = await service.createOrUpdateVideoNote(
      video,
      undefined,
      ["Engineering"],
      DEFAULT_SETTINGS,
      "Tag preservation baseline",
    );
    const linked: VideoItem = { ...video, notePath: created.path };

    // 1. Indented block sequence with personal tags
    const withIndentedPersonal = (await vault.read(created.path)).replace(
      /tags:\n(?:[ \t]*-[ \t]+.*\n)+/,
      [
        "tags:",
        "  - opentube",
        "  - youtube",
        "  - opentube/engineering",
        "  - midterm-review",
        "  - cs/concurrency",
        "",
      ].join("\n"),
    );
    await vault.modify(created.path, withIndentedPersonal);

    await service.createOrUpdateVideoNote(
      { ...linked, watchStatus: "watching" },
      undefined,
      ["Science & Design"],
      DEFAULT_SETTINGS,
      "After indented personal tags",
    );

    const parsedIndented = parseFrontmatterStructure(await vault.read(created.path));
    const tags1 = parsedIndented.lists.get("tags") ?? [];
    for (const expected of [
      "opentube",
      "youtube",
      "opentube/science-design",
      "midterm-review",
      "cs/concurrency",
    ]) {
      assert.equal(
        tags1.filter((t) => t === expected).length,
        1,
        `Expected exactly one "${expected}" in ${JSON.stringify(tags1)}`,
      );
    }

    // 2. Column-zero block sequence with personal tags + repeated metadata sync (no duplication)
    const withColZeroPersonal = (await vault.read(created.path)).replace(
      /tags:\n(?:[ \t]*-[ \t]+.*\n)+/,
      [
        "tags:",
        "- opentube",
        "- youtube",
        "- seminar-2027",
        '- "reading/priority"',
        "- midterm-review",
        "",
      ].join("\n"),
    );
    await vault.modify(created.path, withColZeroPersonal);

    await service.createOrUpdateVideoNote(
      { ...linked, watchStatus: "watched" },
      undefined,
      ["Science & Design"],
      DEFAULT_SETTINGS,
    );
    // Second no-op sync must also keep personal tags intact and unduplicated
    await service.createOrUpdateVideoNote(
      { ...linked, watchStatus: "watched" },
      undefined,
      ["Science & Design"],
      DEFAULT_SETTINGS,
    );

    const parsedColZero = parseFrontmatterStructure(await vault.read(created.path));
    const tags2 = parsedColZero.lists.get("tags") ?? [];
    for (const expected of [
      "opentube",
      "youtube",
      "opentube/science-design",
      "seminar-2027",
      "reading/priority",
      "midterm-review",
    ]) {
      assert.equal(
        tags2.filter((t) => t === expected).length,
        1,
        `Expected exactly one "${expected}" in ${JSON.stringify(tags2)}`,
      );
    }

    // 3. Direct note inline flow array (`tags: [opentube, youtube, ...]`) upgraded via subscription sync
    const directId = "dSysVid0002";
    const directVideo = makeFreshVideo(directId);
    const directPath = await service.saveDirectNote(
      directId,
      directVideo.title,
      DEFAULT_SETTINGS,
      "Direct note before subscribing",
    );
    const directWithInlineTag = (await vault.read(directPath)).replace(
      "tags: [opentube, youtube]",
      "tags: [opentube, youtube, direct-personal, lab/week2]",
    );
    await vault.modify(directPath, directWithInlineTag);

    const upgraded = await service.createOrUpdateVideoNote(
      directVideo,
      undefined,
      ["Engineering"],
      DEFAULT_SETTINGS,
      "Upgraded after subscribing",
    );
    assert.equal(upgraded.path, directPath);
    const parsedInline = parseFrontmatterStructure(await vault.read(directPath));
    const tags3 = parsedInline.lists.get("tags") ?? [];
    for (const expected of [
      "opentube",
      "youtube",
      "opentube/engineering",
      "direct-personal",
      "lab/week2",
    ]) {
      assert.equal(
        tags3.filter((t) => t === expected).length,
        1,
        `Expected exactly one "${expected}" in ${JSON.stringify(tags3)}`,
      );
    }
  });

  it("locates a linked note renamed in the same folder on reopen and appends without creating a duplicate", async () => {
    for (const titleOnly of [false, true]) {
      const settings = { ...DEFAULT_SETTINGS, titleOnly };
      const vault = new MemoryVaultAdapter();
      const service = new NoteService(vault);

      // Populate an unrelated sibling video note in the same folder to ensure video_id matching
      const siblingVideo = makeFreshVideo("dSysVid0002");
      const siblingCreated = await service.createOrUpdateVideoNote(
        siblingVideo,
        undefined,
        ["Engineering"],
        settings,
        "Unrelated sibling note",
      );
      const siblingSnapshot = await vault.read(siblingCreated.path);

      const video = makeFreshVideo("dSysVid0001");
      const firstEntry = timestampNote(video.id, "1:23", "Captured before rename");
      const created = await service.createOrUpdateVideoNote(
        video,
        undefined,
        ["Engineering"],
        settings,
        firstEntry,
      );
      assert.equal(created.created, true);

      // `store` still holds the pre-rename `notePath` on the VideoItem
      const staleLinked: VideoItem = { ...video, notePath: created.path };
      const renamedPath = "OpenTube/Videos/01 - Lock-Free Ring Buffers (Renamed).md";
      assert.notEqual(created.path, renamedPath);

      await vault.create(renamedPath, await vault.read(created.path));
      vault.files.delete(created.path);
      assert.equal(await vault.exists(created.path), false);

      // Verify player reopen reads (`savedBody`, `savedMoments`, `hasDraftEntry`) both in-session
      // and on a fresh NoteService instance (post-reload).
      for (const reader of [service, new NoteService(vault)]) {
        const body = await reader.savedBody(staleLinked.id, settings, staleLinked);
        assert.equal(body.startsWith("---"), false);
        assert.match(body, /Captured before rename/);

        const moments = await reader.savedMoments(staleLinked.id, settings, staleLinked);
        assert.deepEqual(moments, [{ seconds: 83, label: "Captured before rename" }]);

        const hasEntry = await reader.hasDraftEntry(
          staleLinked.id,
          firstEntry,
          settings,
          staleLinked,
        );
        assert.equal(hasEntry, true);
      }

      // Appending a new note with stale `notePath` must update the renamed file in-place with zero duplicates
      const secondEntry = timestampNote(video.id, "2:45", "Appended after same-folder rename");
      const appended = await service.createOrUpdateVideoNote(
        { ...staleLinked, watchStatus: "watching" },
        undefined,
        ["Engineering"],
        settings,
        secondEntry,
      );
      assert.equal(appended.created, false);
      assert.equal(appended.path, renamedPath);
      assert.equal(await vault.exists(created.path), false);
      assert.deepEqual(
        await vault.listMarkdownFiles("OpenTube/Videos"),
        [renamedPath, siblingCreated.path].sort(),
      );

      const finalNote = await vault.read(renamedPath);
      assert.match(finalNote, /Captured before rename/);
      assert.match(finalNote, /Appended after same-folder rename/);
      assert.equal(
        parseFrontmatterStructure(finalNote).scalars.get("status"),
        "watching",
      );

      await service.syncWatchFields({
        ...staleLinked,
        watchStatus: "watched",
        watchLater: false,
      });
      const syncedFm = parseFrontmatterStructure(await vault.read(renamedPath));
      assert.equal(syncedFm.scalars.get("status"), "watched");
      assert.equal(syncedFm.scalars.get("watch_later"), "false");
      assert.equal(await vault.read(siblingCreated.path), siblingSnapshot);
    }
  });

  it("refuses writes when an existing target note has a changed or missing frontmatter type", async () => {
    const vault = new MemoryVaultAdapter();
    const service = new NoteService(vault);
    const video = makeFreshVideo("dSysVid0001");

    const created = await service.createOrUpdateVideoNote(
      video,
      undefined,
      ["Engineering"],
      DEFAULT_SETTINGS,
      "Original verified video note",
    );
    const linked: VideoItem = { ...video, notePath: created.path };
    const validBaseline = await vault.read(created.path);

    // Positive control: quoted `type: "youtube-video"` remains accepted
    await vault.modify(
      created.path,
      validBaseline.replace("type: youtube-video", 'type: "youtube-video"'),
    );
    await service.createOrUpdateVideoNote(
      linked,
      undefined,
      ["Engineering"],
      DEFAULT_SETTINGS,
      "Accepted quoted youtube-video type",
    );
    const baselineWithQuotedType = await vault.read(created.path);
    assert.match(baselineWithQuotedType, /Accepted quoted youtube-video type/);

    // 1. Linked note with changed `type` (e.g., `literature-note`, `"bookmark"`, or removed `type`)
    // must refuse `createOrUpdateVideoNote` (both append and metadata-only sync) and `syncWatchFields`.
    for (const replacementTypeLine of [
      "type: literature-note",
      'type: "bookmark"',
      "category: reference-only",
    ]) {
      const changedTypeDoc = baselineWithQuotedType.replace(
        /^type:.*$/m,
        replacementTypeLine,
      );
      await vault.modify(created.path, changedTypeDoc);

      await assert.rejects(() =>
        service.createOrUpdateVideoNote(
          linked,
          undefined,
          ["Engineering"],
          DEFAULT_SETTINGS,
          "Must not append when type changed",
        ),
      );
      assert.equal(await vault.read(created.path), changedTypeDoc);

      await assert.rejects(() =>
        service.createOrUpdateVideoNote(
          { ...linked, watchStatus: "watched", watchLater: false },
          undefined,
          ["Engineering"],
          DEFAULT_SETTINGS,
          "",
        ),
      );
      assert.equal(await vault.read(created.path), changedTypeDoc);

      await assert.rejects(() =>
        service.syncWatchFields({
          ...linked,
          watchStatus: "watched",
          watchLater: false,
        }),
      );
      assert.equal(await vault.read(created.path), changedTypeDoc);
      assert.deepEqual(await vault.listMarkdownFiles("OpenTube/Videos"), [created.path]);
    }

    // 2. Unlinked video whose default dated note path exists with changed `type` must also refuse write
    const unlinkedVideo = makeFreshVideo("dSysVid0002");
    const unlinkedTarget = service.resolveNotePath(unlinkedVideo, DEFAULT_SETTINGS);
    const unlinkedForeignType = [
      "---",
      "type: bookmark",
      `video_id: "${unlinkedVideo.id}"`,
      `title: "${unlinkedVideo.title}"`,
      "---",
      "",
      "Bookmark file occupying default video note path.",
      "",
    ].join("\n");
    await vault.create(unlinkedTarget, unlinkedForeignType);

    await assert.rejects(() =>
      service.createOrUpdateVideoNote(
        unlinkedVideo,
        undefined,
        [],
        DEFAULT_SETTINGS,
        "Must not overwrite bookmark note",
      ),
    );
    assert.equal(await vault.read(unlinkedTarget), unlinkedForeignType);

    // 3. `saveDirectNote` when `YouTube - <id>.md` exists with a changed `type` must refuse write
    const directId = "DirectTyp01";
    const directPath = await service.saveDirectNote(
      directId,
      "Direct Study Video",
      DEFAULT_SETTINGS,
      "Initial direct note",
    );
    const directChangedType = (await vault.read(directPath)).replace(
      "type: youtube-video",
      "type: article",
    );
    await vault.modify(directPath, directChangedType);

    await assert.rejects(() =>
      service.saveDirectNote(
        directId,
        "Direct Study Video",
        DEFAULT_SETTINGS,
        "Must not append to article note",
      ),
    );
    await assert.rejects(() =>
      service.saveDirectNote(directId, "Direct Study Video", DEFAULT_SETTINGS, ""),
    );
    assert.equal(await vault.read(directPath), directChangedType);
  });
});

it("refuses ambiguous renamed video notes without creating a third file", async () => {
  const vault = new MemoryVaultAdapter();
  const video = {...buildDemoLibraryData().videos.dSysVid0001, notePath:"Study/Old.md"};
  const raw = ["---","type: youtube-video","video_id: dSysVid0001","---","Body"].join("\n");
  for (const name of ["One","Two"]) await vault.create("Study/"+name+".md",raw);
  const service = new NoteService(vault);
  await assert.rejects(service.createOrUpdateVideoNote(video,undefined,[],DEFAULT_SETTINGS,"New"),/Multiple/);
  await assert.rejects(service.syncWatchFields(video),/Multiple/);
  assert.deepEqual([...vault.files.values()],[raw,raw]);
});
