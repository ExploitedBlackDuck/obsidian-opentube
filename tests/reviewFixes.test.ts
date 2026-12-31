import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import { Notice, __setTestLanguage } from "./__mocks__/obsidian";
import { spyOn } from "jest-mock";
import { PlaylistImportError } from "../src/services/courseRules";
import { parseCourse } from "../src/services/courses";
import { fetchPublicPlaylist } from "../src/network/publicPlaylist";
import {
  exportLibraryJson,
  importLibraryJson,
  reviewBackup,
  StaleBackupPreview,
} from "../src/storage/importExport";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { CourseModal } from "../src/ui/courseModal";
import { formatBackupResultMessage, ImportExportModal } from "../src/ui/modals";

const PL_A = "PL" + "a".repeat(32);
const PL_B = "PL" + "b".repeat(32);
const CH_A = "UC" + "c".repeat(22);

function vid(n: number): string {
  return `vid${String(n).padStart(8, "0")}`;
}

interface MockElement {
  tagName: string;
  cls: Set<string>;
  attrs: Map<string, string>;
  text: string;
  value: string;
  type: string;
  checked: boolean;
  disabled: boolean;
  children: MockElement[];
  listeners: Map<string, Array<() => unknown>>;
  onclick?: () => unknown;
  onchange?: () => unknown;
  ownerDocument: {
    defaultView: { fetch?: Window["fetch"] };
    body: { createEl: (tag: string) => MockElement };
  };
  createEl(
    tag: string,
    opts?: {
      cls?: string;
      text?: string;
      type?: string;
      attr?: Record<string, string>;
    },
  ): MockElement;
  createDiv(opts?: { cls?: string; text?: string; attr?: Record<string, string> }): MockElement;
  createSpan(opts?: { cls?: string; text?: string; attr?: Record<string, string> }): MockElement;
  empty(): void;
  setText(text: string): void;
  addClass(cls: string): void;
  removeClass(cls: string): void;
  addEventListener(event: string, cb: () => unknown): void;
  trigger(event: string): void;
  click(): void;
  remove(): void;
  fullText(): string;
  findAll(predicate: (el: MockElement) => boolean): MockElement[];
  findButton(label: string): MockElement | undefined;
  findByAriaLabel(label: string): MockElement | undefined;
}

function createMockRoot(fetchImpl?: Window["fetch"]): MockElement {
  function makeEl(
    tag: string,
    opts?: {
      cls?: string;
      text?: string;
      type?: string;
      attr?: Record<string, string>;
    },
  ): MockElement {
    const cls = new Set<string>(
      (opts?.cls ?? "")
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean),
    );
    const attrs = new Map<string, string>(Object.entries(opts?.attr ?? {}));
    const listeners = new Map<string, Array<() => unknown>>();

    const el: MockElement = {
      tagName: tag.toUpperCase(),
      cls,
      attrs,
      text: opts?.text ?? "",
      value: "",
      type: opts?.type ?? attrs.get("type") ?? "",
      checked: false,
      disabled: false,
      children: [],
      listeners,
      ownerDocument: {
        defaultView: { fetch: fetchImpl },
        body: { createEl: (t) => makeEl(t) },
      },
      createEl(childTag, childOpts) {
        const child = makeEl(childTag, childOpts);
        el.children.push(child);
        return child;
      },
      createDiv(divOpts) {
        return el.createEl("div", divOpts);
      },
      createSpan(spanOpts) {
        return el.createEl("span", spanOpts);
      },
      empty() {
        el.children = [];
        el.text = "";
      },
      setText(next) {
        el.text = next;
      },
      addClass(c) {
        for (const token of c.split(/\s+/).filter(Boolean)) cls.add(token);
      },
      removeClass(c) {
        for (const token of c.split(/\s+/).filter(Boolean)) cls.delete(token);
      },
      addEventListener(event, cb) {
        const list = listeners.get(event) ?? [];
        list.push(cb);
        listeners.set(event, list);
      },
      trigger(event) {
        for (const cb of listeners.get(event) ?? []) {
          cb();
        }
        if (event === "click" && el.onclick) el.onclick();
        if (event === "change" && el.onchange) el.onchange();
      },
      click() {
        if (el.disabled) return;
        if (el.tagName === "INPUT" && el.type === "checkbox") {
          el.checked = !el.checked;
          el.trigger("change");
          return;
        }
        el.trigger("click");
      },
      remove() {},
      fullText(): string {
        return [el.text, ...el.children.map((c) => c.fullText())]
          .filter(Boolean)
          .join(" ");
      },
      findAll(predicate) {
        const out: MockElement[] = [];
        const visit = (node: MockElement) => {
          if (predicate(node)) out.push(node);
          for (const child of node.children) visit(child);
        };
        visit(el);
        return out;
      },
      findButton(label) {
        return el.findAll((node) => node.tagName === "BUTTON" && node.text === label)[0];
      },
      findByAriaLabel(label) {
        return el.findAll((node) => node.attrs.get("aria-label") === label)[0];
      },
    };
    return el;
  }

  return makeEl("div");
}

async function flushTurn(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

function buildPlaylistHtmlWithItems(
  playlistId: string,
  countText: string,
  items: unknown[],
): string {
  const initialData = {
    header: {
      playlistHeaderRenderer: {
        playlistId,
        title: { simpleText: "Test Playlist" },
        numVideosText: { simpleText: countText },
      },
    },
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              selected: true,
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            playlistVideoListRenderer: {
                              playlistId,
                              contents: items,
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
  return `<!doctype html><html><head><script>var ytInitialData = ${JSON.stringify(initialData)};</script></head><body></body></html>`;
}

describe("Review Blocker Regressions", () => {
  it("Fix 1: removeCourse keeps course in memory on disk failure, second Confirm remove cannot falsely report success, retry persists removal, and concurrent changes are preserved", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();
    await store.importCourse({
      id: PL_A,
      title: "Distributed Systems",
      entries: [
        { id: vid(1), title: "Lecture 1" },
        { id: vid(2), title: "Lecture 2" },
      ],
    });

    const logSpy = spyOn(console, "error").mockImplementation(() => {});
    const origSave = adapter.save.bind(adapter);
    let failDisk = true;
    const saveSpy = spyOn(adapter, "save").mockImplementation(async (data) => {
      if (failDisk) throw new Error("ENOSPC: no space left on device");
      await origSave(data);
    });

    const root = createMockRoot();
    const modal = new CourseModal({} as App, store, () => {});
    (modal as unknown as { contentEl: MockElement }).contentEl = root;
    Notice.messages.length = 0;
    modal.onOpen();

    try {
      root.findButton("Remove")!.click();

      // 1st Confirm remove fails on disk: course must remain in memory and UI must NOT announce success
      root.findButton("Confirm remove")!.click();
      await flushTurn();

      const statusEl = root.findAll((el) => el.cls.has("opentube-modal-status"))[0]!;
      assert.equal(statusEl.cls.has("is-error"), true);
      assert.doesNotMatch(statusEl.text, /^Removed course/);
      assert.equal(Notice.messages.some((m) => m.startsWith("Removed course")), false);
      assert.equal(store.listCourses().length, 1);

      // Concurrent change while disk is STILL failing (triggers store event & modal re-render)
      await store.setVideoStatus(vid(1), "watched");
      await store.linkVideoNote(vid(2), "Notes/Lecture-2.md");
      await flushTurn();

      // Confirm remove button is still present after concurrent store render
      assert.ok(root.findButton("Confirm remove"));

      // 2nd Confirm remove while disk STILL fails: must ALSO fail and NEVER falsely announce success
      root.findButton("Confirm remove")!.click();
      await flushTurn();
      assert.equal(statusEl.cls.has("is-error"), true);
      assert.doesNotMatch(statusEl.text, /^Removed course/);
      assert.equal(Notice.messages.some((m) => m.startsWith("Removed course")), false);
      assert.equal(store.listCourses().length, 1);

      // Disk recovers -> 3rd Confirm remove persists BOTH course removal and concurrent changes!
      failDisk = false;
      root.findButton("Confirm remove")!.click();
      await flushTurn();

      assert.equal(statusEl.cls.has("is-error"), false);
      assert.match(statusEl.text, /^Removed course “Distributed Systems”\./);
      assert.equal(Notice.messages.some((m) => m.startsWith("Removed course “Distributed Systems”")), true);
      assert.equal(store.listCourses().length, 0);

      const reloaded = new OpenTubeStore(adapter);
      await reloaded.load();
      assert.equal(reloaded.listCourses().length, 0);
      assert.equal(reloaded.getVideo(vid(1))?.watchStatus, "watched");
      assert.equal(reloaded.getVideo(vid(2))?.notePath, "Notes/Lecture-2.md");

      // Also verify concurrent mutation during an in-flight failing removeCourse save is preserved
      await store.importCourse({
        id: PL_B,
        title: "Course B",
        entries: [{ id: vid(5), title: "Lesson B1" }],
      });
      let releaseSave!: () => void;
      const saveGate = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      failDisk = true;
      saveSpy.mockImplementationOnce(async () => {
        await saveGate;
        throw new Error("Transient I/O error");
      });

      const removePromise = store.removeCourse(PL_B);
      await Promise.resolve();
      const concurrentStatusPromise = store.setVideoStatus(vid(5), "watching");
      releaseSave();

      await assert.rejects(() => removePromise);
      await concurrentStatusPromise;
      assert.equal(store.listCourses().some((c) => c.id === PL_B), true);
      assert.equal(store.getVideo(vid(5))?.watchStatus, "watching");

      failDisk = false;
      assert.equal(await store.removeCourse(PL_B), true);
      const reloaded2 = new OpenTubeStore(adapter);
      await reloaded2.load();
      assert.equal(reloaded2.listCourses().length, 0);
      assert.equal(reloaded2.getVideo(vid(5))?.watchStatus, "watching");
    } finally {
      modal.onClose();
      saveSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it("Fix 2a: requires verified matching integer playlist_count before replacing an existing course from local JSON and validates playlist_index when present", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();

    // Brand-new local JSON import without playlist_count still works
    const initialNew = parseCourse(
      JSON.stringify({
        id: PL_B,
        title: "New Local Course",
        entries: [{ id: vid(20), title: "Intro" }],
      }),
    );
    await store.importCourse(initialNew);
    assert.equal(store.listCourses().find((c) => c.id === PL_B)?.entries.length, 1);

    // Import complete 3-lesson course PL_A
    const completeThree = parseCourse(
      JSON.stringify({
        _type: "playlist",
        id: PL_A,
        title: "Complete Compilers Course",
        playlist_count: 3,
        entries: [
          { id: vid(1), title: "Lexing", playlist_index: 1 },
          { id: vid(2), title: "Parsing", playlist_index: 2 },
          { id: vid(3), title: "Codegen", playlist_index: 3 },
        ],
      }),
    );
    await store.importCourse(completeThree);

    // Attempting to replace existing PL_A with a 1-lesson local JSON fragment missing playlist_count (or null) must reject!
    for (const badCount of [undefined, null]) {
      const fragmentRaw = JSON.stringify({
        _type: "playlist",
        id: PL_A,
        title: "Fragment",
        ...(badCount === null ? { playlist_count: null } : {}),
        entries: [{ id: vid(1), title: "Only Lexing" }],
      });
      const parsedFragment = parseCourse(fragmentRaw);
      await assert.rejects(
        () => store.importCourse(parsedFragment),
        (err: unknown) => err instanceof PlaylistImportError && err.code === "missing_count",
      );

      // Also rejected in CourseModal Preview JSON for an existing course
      const root = createMockRoot();
      const modal = new CourseModal({} as App, store, () => {});
      (modal as unknown as { contentEl: MockElement }).contentEl = root;
      modal.onOpen();
      const jsonArea = root.findByAriaLabel("Playlist export JSON")!;
      jsonArea.value = fragmentRaw;
      jsonArea.trigger("input");
      root.findButton("Preview JSON")!.click();
      const statusEl = root.findAll((el) => el.cls.has("opentube-modal-status"))[0]!;
      assert.equal(statusEl.cls.has("is-error"), true);
      assert.equal(root.findButton("Reimport course"), undefined);
      modal.onClose();
    }

    // Even if previewed before the course existed, concurrent creation before Save course still rejects unverified count
    const plC = "PL" + "d".repeat(32);
    const rootRace = createMockRoot();
    const modalRace = new CourseModal({} as App, store, () => {});
    (modalRace as unknown as { contentEl: MockElement }).contentEl = rootRace;
    modalRace.onOpen();
    const areaRace = rootRace.findByAriaLabel("Playlist export JSON")!;
    areaRace.value = JSON.stringify({
      id: plC,
      title: "Fragment C",
      entries: [{ id: vid(30), title: "Only 1" }],
    });
    areaRace.trigger("input");
    rootRace.findButton("Preview JSON")!.click();
    assert.ok(rootRace.findButton("Save course"));
    await store.importCourse({
      id: plC,
      title: "Full C",
      entries: [
        { id: vid(30), title: "C1" },
        { id: vid(31), title: "C2" },
      ],
    });
    rootRace.findButton("Save course")?.click();
    await flushTurn();
    assert.equal(store.listCourses().find((c) => c.id === plC)?.entries.length, 2);
    modalRace.onClose();

    // Complete course PL_A remains intact with all 3 lessons
    assert.equal(store.listCourses().find((c) => c.id === PL_A)?.entries.length, 3);

    // Validating playlist_index when present: rejects wrong, gapped, 0-based, float, or non-numeric playlist_index
    for (const badEntries of [
      [{ id: vid(1), title: "Starts at 2", playlist_index: 2 }],
      [{ id: vid(1), title: "Zero based", playlist_index: 0 }],
      [
        { id: vid(1), title: "L1", playlist_index: 1 },
        { id: vid(2), title: "Skipped 2", playlist_index: 3 },
      ],
      [{ id: vid(1), title: "Float", playlist_index: 1.5 }],
      [{ id: vid(1), title: "String", playlist_index: "1" }],
    ]) {
      assert.throws(
        () =>
          parseCourse(
            JSON.stringify({
              id: PL_A,
              title: "Bad Index",
              playlist_count: badEntries.length,
              entries: badEntries,
            }),
          ),
        (err: unknown) => err instanceof PlaylistImportError && err.code === "index_mismatch",
      );
    }

    // Replacing PL_A with verified integer playlist_count succeeds, and reload + normalized Course import still succeed
    const verifiedReplacement = parseCourse(
      JSON.stringify({
        id: PL_A,
        title: "Compilers v2",
        playlist_count: 2,
        entries: [
          { id: vid(1), title: "Lexing & Parsing", playlist_index: 1 },
          { id: null, title: "[Private video]", playlist_index: null },
        ],
      }),
    );
    await store.importCourse(verifiedReplacement);
    assert.equal(store.listCourses().find((c) => c.id === PL_A)?.entries.length, 2);

    const reloaded = new OpenTubeStore(adapter);
    await reloaded.load();
    assert.equal(reloaded.listCourses().find((c) => c.id === PL_A)?.entries.length, 2);
  });

  it("Fix 2b: restores existing course order from reviewed backup only on explicit opt-in while preserving local titles, notes, and progress and rejecting stale reviews", async () => {
    const backupStore = new OpenTubeStore(new MemoryStorageAdapter());
    await backupStore.load();
    await backupStore.importCourse({
      id: PL_A,
      title: "Backup Upstream Title",
      entries: [
        { id: vid(1), title: "Lesson 1" },
        { id: vid(2), title: "Lesson 2" },
        { id: vid(3), title: "Lesson 3" },
      ],
    });
    await backupStore.linkVideoNote(vid(1), "Notes/Backup-L1.md");
    await backupStore.linkVideoNote(vid(2), "Notes/Backup-L2.md");
    const rawBackup = exportLibraryJson(backupStore.getData());

    const localStore = new OpenTubeStore(new MemoryStorageAdapter());
    await localStore.load();
    await localStore.importCourse({
      id: PL_A,
      title: "My Custom Local Course Title",
      entries: [
        { id: vid(2), title: "Lesson 2" },
        { id: vid(1), title: "Lesson 1" },
      ],
    });
    await localStore.setVideoStatus(vid(1), "watched");
    await localStore.setVideoStatus(vid(2), "watched");
    await localStore.linkVideoNote(vid(2), "Notes/Local-Custom-L2.md");

    // 1. Default merge keeps local course order untouched
    const reviewDefault = reviewBackup(localStore, rawBackup);
    assert.equal(reviewDefault.counts.courseOrders, 1);
    await importLibraryJson(localStore, rawBackup, {
      validatePreview: reviewDefault.validate,
    });
    assert.deepEqual(
      localStore.listCourses()[0]?.entries.map((e) => e.id),
      [vid(2), vid(1)],
    );
    assert.equal(localStore.getVideo(vid(1))?.notePath, "Notes/Backup-L1.md");
    assert.equal(localStore.getVideo(vid(2))?.notePath, "Notes/Local-Custom-L2.md");

    // 2. Stale review rejection when local course changes after reviewBackup
    const staleReview = reviewBackup(localStore, rawBackup);
    await localStore.importCourse({
      id: PL_B,
      title: "Concurrent Course",
      entries: [{ id: vid(9), title: "Extra" }],
    });
    await assert.rejects(
      () =>
        importLibraryJson(localStore, rawBackup, {
          restoreCourseOrder: true,
          validatePreview: staleReview.validate,
        }),
      StaleBackupPreview,
    );

    // Also rejects stale course-lesson progress mutation occurring while checkpoint() yields
    const checkpointStaleReview = reviewBackup(localStore, rawBackup);
    spyOn(localStore, "checkpoint").mockImplementationOnce(async () => {
      await localStore.setVideoStatus(vid(9), "watched");
    });
    await assert.rejects(
      () =>
        importLibraryJson(localStore, rawBackup, {
          restoreCourseOrder: true,
          validatePreview: checkpointStaleReview.validate,
        }),
      StaleBackupPreview,
    );
    assert.deepEqual(
      localStore.listCourses().find((c) => c.id === PL_A)?.entries.map((e) => e.id),
      [vid(2), vid(1)],
    );

    // 3. Explicit opt-in with fresh review restores backup lesson order while preserving local title, notes, and watched progress
    const freshReview = reviewBackup(localStore, rawBackup);
    const res = await importLibraryJson(localStore, rawBackup, {
      restoreCourseOrder: true,
      validatePreview: freshReview.validate,
    });
    assert.equal(res.coursesRestored, 1);

    const updatedCourse = localStore.listCourses().find((c) => c.id === PL_A)!;
    assert.equal(updatedCourse.title, "My Custom Local Course Title");
    assert.deepEqual(
      updatedCourse.entries.map((e) => e.id),
      [vid(1), vid(2), vid(3)],
    );
    assert.equal(localStore.getVideo(vid(1))?.watchStatus, "watched");
    assert.equal(localStore.getVideo(vid(2))?.watchStatus, "watched");
    assert.equal(localStore.getVideo(vid(1))?.notePath, "Notes/Backup-L1.md");
    assert.equal(localStore.getVideo(vid(2))?.notePath, "Notes/Local-Custom-L2.md");
  });

  it("Fix 3: rejects malformed or wrong display indexes including numeric 99 and unknown objects while preserving genuinely absent indexes", async () => {
    const ctrl = new AbortController();
    const playlistUrl = `https://www.youtube.com/playlist?list=${PL_A}`;

    for (const badIndex of [
      99,
      1,
      0,
      -1,
      1.5,
      true,
      false,
      [],
      ["1"],
      {},
      { unknownKey: "1" },
      { value: 99 },
      { simpleText: 99 },
      { content: null },
      { simpleText: "" },
      { simpleText: "   " },
      { runs: [] },
      { runs: [99] },
      { runs: [{ text: "" }] },
      { simpleText: "99" },
      { runs: [{ text: "2" }] },
    ]) {
      const html = buildPlaylistHtmlWithItems(PL_A, "1 video", [
        {
          playlistVideoRenderer: {
            videoId: vid(1),
            title: { simpleText: "Lesson 1" },
            index: badIndex,
            isPlayable: true,
          },
        },
      ]);

      await assert.rejects(
        () => fetchPublicPlaylist(playlistUrl, ctrl.signal, async () => html),
        (err: unknown) => err instanceof PlaylistImportError && err.code === "index_mismatch",
        `Expected display index ${JSON.stringify(badIndex)} to be rejected with index_mismatch`,
      );
    }

    // Genuinely absent indexes (omitted / undefined / null) and valid text indexes continue to succeed
    const validHtml = buildPlaylistHtmlWithItems(PL_A, "3 videos", [
      {
        playlistVideoRenderer: {
          videoId: vid(1),
          title: { simpleText: "Lesson 1" },
          index: { simpleText: "1" },
          isPlayable: true,
        },
      },
      {
        playlistVideoRenderer: {
          title: { simpleText: "[Private video]" },
          isPlayable: false,
        },
      },
      {
        playlistVideoRenderer: {
          videoId: vid(3),
          title: { simpleText: "Lesson 3" },
          index: null,
          isPlayable: true,
        },
      },
    ]);

    const parsed = await fetchPublicPlaylist(playlistUrl, ctrl.signal, async () => validHtml);
    assert.deepEqual(parsed.entries, [
      { id: vid(1), title: "Lesson 1" },
      { id: null, title: "[Private video]" },
      { id: vid(3), title: "Lesson 3" },
    ]);
  });

  it("Fix 4: reimporting a course with changed lesson titles updates course-origin dashboard video titles while preserving feed metadata, links, and progress", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();

    // Feed-backed video V2 already discovered from a subscribed channel
    await store.addChannel({ id: CH_A, title: "Systems Lab Channel" });
    await store.mergeFeedEntries(
      CH_A,
      [
        {
          videoId: vid(2),
          channelId: CH_A,
          channelTitle: "Systems Lab Channel",
          title: "Canonical Feed Upload Title",
          url: `https://www.youtube.com/watch?v=${vid(2)}`,
          description: "Feed description",
          publishedAt: "2026-10-01T12:00:00.000Z",
        },
      ],
      "2026-10-02T00:00:00.000Z",
    );

    // Initial course import creates course-origin video V1 and references feed-backed V2
    await store.importCourse({
      id: PL_A,
      title: "Operating Systems",
      entries: [
        { id: vid(1), title: "Draft Lecture 1" },
        { id: vid(2), title: "Course Slot 2" },
      ],
    });

    await store.setVideoStatus(vid(1), "watched");
    await store.toggleWatchLater(vid(1), true);
    await store.linkVideoNote(vid(1), "Notes/OS-1.md");
    await store.markSavedToOpenMarks(vid(1), "OpenMarks/os-1.md");

    await store.setVideoStatus(vid(2), "watched");
    await store.linkVideoNote(vid(2), "Notes/OS-2.md");

    // Reimport course with updated lesson titles
    await store.importCourse({
      id: PL_A,
      title: "Operating Systems (Fall)",
      entries: [
        { id: vid(1), title: "Final Lecture 1: Processes & Threads" },
        { id: vid(2), title: "Renamed Slot 2 (Should Not Overwrite Feed)" },
      ],
    });

    // Course-origin video V1 updated its dashboard title while preserving links and progress
    const v1 = store.getVideo(vid(1))!;
    assert.equal(v1.title, "Final Lecture 1: Processes & Threads");
    assert.equal(v1.watchStatus, "watched");
    assert.equal(v1.watchLater, true);
    assert.equal(v1.notePath, "Notes/OS-1.md");
    assert.equal(v1.savedToOpenMarks, true);
    assert.equal(v1.openMarksRef, "OpenMarks/os-1.md");

    // Feed-backed video V2 preserved its canonical feed metadata, links, and progress
    const v2 = store.getVideo(vid(2))!;
    assert.equal(v2.title, "Canonical Feed Upload Title");
    assert.equal(v2.channelId, CH_A);
    assert.equal(v2.channelTitle, "Systems Lab Channel");
    assert.equal(v2.description, "Feed description");
    assert.equal(v2.publishedAt, "2026-10-01T12:00:00.000Z");
    assert.equal(v2.watchStatus, "watched");
    assert.equal(v2.notePath, "Notes/OS-2.md");

    const reloaded = new OpenTubeStore(adapter);
    await reloaded.load();
    assert.equal(reloaded.getVideo(vid(1))?.title, "Final Lecture 1: Processes & Threads");
    assert.equal(reloaded.getVideo(vid(2))?.title, "Canonical Feed Upload Title");

    // Once course-origin V1 is adopted by a subscribed channel feed, later course reimports preserve the feed title
    await store.mergeFeedEntries(
      CH_A,
      [
        {
          videoId: vid(1),
          channelId: CH_A,
          channelTitle: "Systems Lab Channel",
          title: "Adopted Feed Lecture 1",
          url: `https://www.youtube.com/watch?v=${vid(1)}`,
          description: "Adopted feed description",
          publishedAt: "2026-10-05T12:00:00.000Z",
        },
      ],
      "2026-10-06T00:00:00.000Z",
    );
    await store.importCourse({
      id: PL_A,
      title: "Operating Systems (Winter)",
      entries: [
        { id: vid(1), title: "Playlist Override After Feed Adoption" },
        { id: vid(2), title: "Renamed Slot 2" },
      ],
    });
    assert.equal(store.getVideo(vid(1))?.title, "Adopted Feed Lecture 1");
    assert.equal(store.getVideo(vid(1))?.channelId, CH_A);
  });

  it("Fix 5: includes actual added/restored course and note link counts in backup completion messages in English and German", async () => {
    const backupSource = new OpenTubeStore(new MemoryStorageAdapter());
    await backupSource.load();
    await backupSource.importCourse({
      id: PL_A,
      title: "Course A",
      entries: [
        { id: vid(1), title: "A1" },
        { id: vid(2), title: "A2" },
      ],
    });
    await backupSource.importCourse({
      id: PL_B,
      title: "Course B",
      entries: [{ id: vid(3), title: "B1" }],
    });
    await backupSource.linkVideoNote(vid(1), "Notes/A1.md");
    await backupSource.linkVideoNote(vid(2), "Notes/A2.md");
    const rawBackup = exportLibraryJson(backupSource.getData());

    async function runModalMerge(locale?: string): Promise<string> {
      __setTestLanguage(locale);
      try {
        const target = new OpenTubeStore(new MemoryStorageAdapter());
        await target.load();
        // PL_A exists locally with reversed order and missing note links on vid(1) & vid(2); PL_B is brand new!
        await target.importCourse({
          id: PL_A,
          title: "Local A",
          entries: [
            { id: vid(2), title: "A2" },
            { id: vid(1), title: "A1" },
          ],
        });

        const root = createMockRoot();
        const modal = new ImportExportModal({} as App, target);
        (modal as unknown as { contentEl: MockElement }).contentEl = root;
        Notice.messages.length = 0;
        modal.onOpen();

        // Enable course-order restoration toggle if present
        const toggles = root.findAll((el) => el.tagName === "INPUT" && el.type === "checkbox");
        if (toggles[1]) {
          toggles[1].click();
        }

        const textarea = root.findAll((el) => el.cls.has("opentube-import-textarea"))[0]!;
        textarea.value = rawBackup;
        textarea.trigger("input");

        const previewLabel = locale?.startsWith("de") ? "Importvorschau" : "Preview import";
        const mergeLabel = locale?.startsWith("de") ? "Sicherung zusammenführen" : "Merge backup";

        root.findButton(previewLabel)!.click();
        await flushTurn();
        root.findButton(mergeLabel)!.click();
        await flushTurn();

        return Notice.messages[Notice.messages.length - 1] ?? "";
      } finally {
        __setTestLanguage(undefined);
      }
    }

    const enMsg = await runModalMerge("en");
    assert.equal(
      enMsg,
      "Imported 0 channels, 1 video, 1 course. Restored 1 course, 2 note links (2 existing videos).",
    );

    const deMsg = await runModalMerge("de-DE");
    assert.equal(
      deMsg,
      "Importiert: 0 Kanäle, 1 Video, 1 Kurs. Wiederhergestellt: 1 Kurs, 2 Notizverknüpfungen (2 vorhandene Videos).",
    );

    // Singular and plural formatting checks in English and German
    assert.equal(
      formatBackupResultMessage(
        {
          collectionsAdded: 0,
          channelsAdded: 2,
          videosAdded: 4,
          videosSkippedDuplicate: 1,
          coursesAdded: 2,
          coursesRestored: 2,
          notesRestored: 1,
        },
        "en",
      ),
      "Imported 2 channels, 4 videos, 2 courses. Restored 2 courses, 1 note link (1 existing video).",
    );
    assert.equal(
      formatBackupResultMessage(
        {
          collectionsAdded: 0,
          channelsAdded: 1,
          videosAdded: 0,
          videosSkippedDuplicate: 1,
          coursesAdded: 2,
          coursesRestored: 2,
          notesRestored: 1,
        },
        "de-DE",
      ),
      "Importiert: 1 Kanal, 0 Videos, 2 Kurse. Wiederhergestellt: 2 Kurse, 1 Notizverknüpfung (1 vorhandenes Video).",
    );
  });
});
