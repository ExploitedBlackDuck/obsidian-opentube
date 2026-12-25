import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import {
  Course,
  courseProgress,
  MAX_COURSE_ENTRIES,
  MAX_COURSE_JSON_LENGTH,
  parseCourse,
} from "../src/services/courses";
import { CourseModal } from "../src/ui/courseModal";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";

const PL_A = "PL" + "a".repeat(32);
const PL_B = "PL" + "b".repeat(32);
const PL_HEX = "PL" + "0123456789abcdef";
const CH_CREATOR = "UC" + "c".repeat(22);

function vid(n: number): string {
  return `vid${String(n).padStart(8, "0")}`;
}

function buildYtDlpFixture(
  size: number,
  playlistId = PL_A,
  title = "Systems Course",
): string {
  const entries = Array.from({ length: size }, (_, i) => {
    if (i === 1) {
      return {
        id: vid(9999),
        title: "[Private video]",
        availability: "private",
      };
    }
    if (i === 3 && size > 15) {
      return null;
    }
    const repeatedIndex = i % 50;
    return {
      _type: "url",
      id: vid(repeatedIndex),
      url: `https://www.youtube.com/watch?v=${vid(repeatedIndex)}`,
      title: `Lesson ${i + 1}`,
      availability: i % 2 === 0 ? "public" : null,
    };
  });

  return JSON.stringify({
    _type: "playlist",
    id: playlistId,
    title,
    playlist_count: size,
    entries,
  });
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
  listeners: Map<string, Array<() => void>>;
  ownerDocument: { defaultView: { fetch?: Window["fetch"] } };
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
  addEventListener(event: string, cb: () => void): void;
  trigger(event: string): void;
  click(): void;
  fullText(): string;
  findAll(predicate: (el: MockElement) => boolean): MockElement[];
  findButton(label: string): MockElement | undefined;
  findByAriaLabel(label: string): MockElement | undefined;
}

function createMockRoot(fetchImpl?: Window["fetch"]): MockElement {
  const ownerDocument = { defaultView: { fetch: fetchImpl } };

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
    const listeners = new Map<string, Array<() => void>>();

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
      ownerDocument,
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

async function flushTurn(ticks = 5): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

describe("parseCourse & courseProgress", () => {
  for (const size of [15, 16, 101]) {
    it(`parses ${size}-lesson yt-dlp flat playlist JSON in order with unavailable slots and repeats`, () => {
      const course = parseCourse(buildYtDlpFixture(size, PL_A, `Course ${size}`));
      assert.equal(course.id, PL_A);
      assert.equal(course.title, `Course ${size}`);
      assert.equal(course.entries.length, size);
      assert.deepEqual(course.entries[0], { id: vid(0), title: "Lesson 1" });
      assert.deepEqual(course.entries[1], { id: null, title: "[Private video]" });

      if (size > 15) {
        assert.deepEqual(course.entries[3], { id: null, title: "Unavailable lesson" });
      }
      if (size === 101) {
        assert.equal(course.entries[0].id, vid(0));
        assert.equal(course.entries[50].id, vid(0));
        assert.equal(course.entries[100].id, vid(0));
      }

      const watchedSet = new Set<string>();
      const initial = courseProgress(course, (id) => watchedSet.has(id));
      const expectedUnavailable = size > 15 ? 2 : 1;
      assert.equal(initial.total, size - expectedUnavailable);
      assert.equal(initial.done, 0);
      assert.equal(initial.next, vid(0));

      watchedSet.add(vid(0));
      const afterFirst = courseProgress(course, (id) => watchedSet.has(id));
      assert.equal(afterFirst.done, size === 101 ? 3 : 1);
      assert.equal(afterFirst.next, vid(2));

      for (const entry of course.entries) {
        if (entry.id) watchedSet.add(entry.id);
      }
      const completed = courseProgress(course, (id) => watchedSet.has(id));
      assert.equal(completed.done, completed.total);
      assert.equal(completed.next, null);
    });
  }

  it("supports BOM, 16-hex PL IDs, unlisted lessons, and various unavailable markers", () => {
    const raw =
      "\uFEFF" +
      JSON.stringify({
        id: PL_HEX,
        title: "Hex Playlist",
        entries: [
          { id: vid(1), title: "Unlisted Intro", availability: "unlisted" },
          { id: vid(2), title: "Deleted video" },
          { id: vid(3), title: "[Deleted video]" },
          { id: vid(4), title: "Members Only", availability: "subscriber_only" },
          { id: null, title: "Removed Slot" },
        ],
      });
    const course = parseCourse(raw);
    assert.equal(course.id, PL_HEX);
    assert.deepEqual(course.entries, [
      { id: vid(1), title: "Unlisted Intro" },
      { id: null, title: "Deleted video" },
      { id: null, title: "[Deleted video]" },
      { id: null, title: "Members Only" },
      { id: null, title: "Removed Slot" },
    ]);
  });

  it("rejects invalid playlist IDs, mismatched playlist_count, out-of-range sizes, and malformed entries", () => {
    const validEntry = { id: vid(1), title: "Valid" };
    const invalidPayloads = [
      "",
      "{",
      "[]",
      "x".repeat(MAX_COURSE_JSON_LENGTH + 1),
      JSON.stringify({ id: "WL", entries: [validEntry] }),
      JSON.stringify({ id: CH_CREATOR, entries: [validEntry] }),
      JSON.stringify({ id: ` ${PL_A} `, entries: [validEntry] }),
      JSON.stringify({ _type: "video", id: PL_A, entries: [validEntry] }),
      JSON.stringify({ id: PL_A, entries: [] }),
      JSON.stringify({
        id: PL_A,
        entries: Array.from({ length: MAX_COURSE_ENTRIES + 1 }, () => validEntry),
      }),
      JSON.stringify({ id: PL_A, playlist_count: 2, entries: [validEntry] }),
      JSON.stringify({ id: PL_A, playlist_count: "1", entries: [validEntry] }),
      JSON.stringify({ id: PL_A, entries: [{ id: "bad-id", title: "Bad" }] }),
      JSON.stringify({
        id: PL_A,
        entries: [{ id: vid(1), title: "Foreign", playlist_id: PL_B }],
      }),
      JSON.stringify({ id: PL_A, entries: ["not-an-object"] }),
      JSON.stringify({ id: PL_A, entries: [{}] }),
      JSON.stringify({ id: PL_A, entries: [{ title: "Missing ID unmarked" }] }),
      JSON.stringify({
        id: PL_A,
        entries: [{ id: null, title: "Contradictory playable", availability: "public" }],
      }),
    ];

    for (const bad of invalidPayloads) {
      assert.throws(() => parseCourse(bad));
    }
  });

  it("preserves video IDs when explicit public/unlisted availability outranks unavailable titles in yt-dlp JSON", () => {
    const raw = JSON.stringify({
      id: PL_A,
      title: "Explicit Availability Course",
      entries: [
        { id: vid(1), title: "Deleted video", availability: "public" },
        { id: vid(2), title: "[Private video]", availability: "unlisted" },
        { id: vid(3), title: "[Deleted video]" },
      ],
    });
    const parsed = parseCourse(raw);
    assert.deepEqual(parsed.entries, [
      { id: vid(1), title: "Deleted video" },
      { id: vid(2), title: "[Private video]" },
      { id: null, title: "[Deleted video]" },
    ]);
  });
});

describe("CourseModal, store persistence, shared progress & reimport", () => {
  function mountModal(
    store: OpenTubeStore,
    play: (id: string) => void,
    fetchImpl?: Window["fetch"],
  ): { modal: CourseModal; root: MockElement } {
    const modal = new CourseModal({} as App, store, play);
    const root = createMockRoot(fetchImpl);
    Object.assign(modal, { contentEl: root });
    modal.onOpen();
    return { modal, root };
  }

  it("previews a selected export and ignores a late file read after input changes",async()=>{
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const {modal, root} = mountModal(store,()=>{});
    const file = root.findByAriaLabel("Choose playlist JSON")!;
    const raw = JSON.stringify({id:PL_A,title:"Study",entries:[{id:vid(0),title:"First"}]});
    Object.assign(file,{files:[{size:raw.length,text:async()=>raw}]});
    file.trigger("change");
    root.findByAriaLabel("Playlist URL")!.trigger("input");
    await flushTurn();
    assert.equal(root.findButton("Save course"),undefined);
    file.trigger("change");
    await flushTurn();
    assert.ok(root.findButton("Save course"));
    assert.equal(store.listCourses().length,0);
    modal.onClose();
  });

  it("previews local JSON without writing, supports cancel, saves on confirmation, and shares progress across restarts and reimports", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();

    // Pre-populate a subscribed channel video with watched status and linked notePath
    await store.addChannel({ id: CH_CREATOR, title: "Creator" });
    await store.mergeFeedEntries(
      CH_CREATOR,
      [
        {
          videoId: vid(0),
          channelId: CH_CREATOR,
          channelTitle: "Creator",
          title: "Original Channel Upload",
          url: `https://www.youtube.com/watch?v=${vid(0)}`,
          description: "",
          publishedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      "2026-12-01T01:00:00.000Z",
    );
    await store.setVideoStatus(vid(0), "watched");
    await store.linkVideoNote(vid(0), "OpenTube/Videos/Lesson-1.md");

    const played: string[] = [];
    const { modal, root } = mountModal(store, (id) => played.push(id));

    // Preview 16-entry JSON and cancel first: store must remain untouched
    const jsonArea = root.findByAriaLabel("Playlist export JSON")!;
    jsonArea.value = buildYtDlpFixture(16, PL_A, "Compilers 101");
    jsonArea.trigger("input");
    root.findButton("Preview JSON")!.click();

    assert.equal(store.listCourses().length, 0);
    assert.equal(store.listVideos().length, 1);
    assert.match(root.fullText(), /16 total · 14 playable · 1 watched · 2 unavailable/);

    root.findButton("Cancel preview")!.click();
    assert.equal(store.listCourses().length, 0);
    assert.equal(root.findButton("Save course"), undefined);

    // Preview again and save
    jsonArea.value = buildYtDlpFixture(16, PL_A, "Compilers 101");
    jsonArea.trigger("input");
    root.findButton("Preview JSON")!.click();
    root.findButton("Save course")!.click();
    await flushTurn();

    assert.equal(store.listCourses().length, 1);
    assert.equal(store.getVideo(vid(0))?.watchStatus, "watched");
    assert.equal(store.getVideo(vid(0))?.notePath, "OpenTube/Videos/Lesson-1.md");

    // Resume skips vid(0) (watched) and index 1 (unavailable) -> plays vid(2) without marking watched
    root.findButton("Resume")!.click();
    assert.deepEqual(played, [vid(2)]);
    assert.equal(store.getVideo(vid(2))?.watchStatus, "unwatched");

    // Toggle vid(2) watched via checkbox -> Resume advances past index 3 (null) to vid(4)
    const vid2Box = root.findAll(
      (el) => el.tagName === "INPUT" && el.type === "checkbox" && el.attrs.get("data-video-id") === vid(2),
    )[0];
    assert.ok(vid2Box);
    vid2Box.click();
    await flushTurn();

    assert.equal(store.getVideo(vid(2))?.watchStatus, "watched");
    root.findButton("Resume")!.click();
    assert.deepEqual(played, [vid(2), vid(4)]);

    // Import a second course sharing vid(2) and repeating vid(4) twice
    const secondCourseJson = JSON.stringify({
      id: PL_B,
      title: "Review Track",
      entries: [
        { id: vid(2), title: "Shared Lesson" },
        { id: vid(4), title: "Drill Part A" },
        { id: vid(4), title: "Drill Part B (Repeat)" },
      ],
    });
    jsonArea.value = secondCourseJson;
    jsonArea.trigger("input");
    root.findButton("Preview JSON")!.click();
    root.findButton("Save course")!.click();
    await flushTurn();

    // Shared vid(2) is already watched (1/3); marking vid(4) watched marks both repeat slots -> 3/3!
    assert.match(root.fullText(), /1\/3 watched/);
    const vid4Boxes = root.findAll(
      (el) => el.tagName === "INPUT" && el.type === "checkbox" && el.attrs.get("data-video-id") === vid(4),
    );
    assert.equal(vid4Boxes.length, 2);
    vid4Boxes[0].click();
    await flushTurn();
    assert.match(root.fullText(), /3\/3 watched/);

    modal.onClose();

    // Reopen vault from persisted storage and reimport PL_A with moved & removed lessons
    const reloaded = new OpenTubeStore(adapter);
    await reloaded.load();
    assert.equal(reloaded.listCourses().length, 2);
    assert.equal(reloaded.getVideo(vid(0))?.notePath, "OpenTube/Videos/Lesson-1.md");
    assert.equal(reloaded.getVideo(vid(2))?.watchStatus, "watched");

    const videoCountBeforeReimport = reloaded.listVideos().length;
    const reorderedCourse: Course = {
      id: PL_A,
      title: "Compilers 101 (Updated)",
      entries: [
        { id: vid(5), title: "New Intro" },
        { id: vid(0), title: "Moved Original" },
        { id: null, title: "Archived Slot" },
      ],
    };
    await reloaded.importCourse(reorderedCourse);
    assert.equal(reloaded.listCourses().length, 2);
    assert.equal(reloaded.listVideos().length, videoCountBeforeReimport);
    assert.equal(reloaded.getVideo(vid(0))?.watchStatus, "watched");
    assert.equal(reloaded.getVideo(vid(0))?.notePath, "OpenTube/Videos/Lesson-1.md");
    assert.equal(reloaded.getVideo(vid(2))?.watchStatus, "watched");
    assert.deepEqual(
      courseProgress(
        reloaded.listCourses().find((c) => c.id === PL_A)!,
        (id) => reloaded.getVideo(id)?.watchStatus === "watched",
      ),
      { done: 1, total: 2, next: vid(5) },
    );
  });

  it("clears the ephemeral API key immediately, previews 101 URL lessons, and leaves library intact on cancel or failed fetch", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();

    // First import a 101-entry course via fetchCourseSource
    let pageCalls = 0;
    const okFetch: Window["fetch"] = async (_input, init) => {
      const offset = 50 * pageCalls++;
      assert.equal(new Headers(init?.headers).get("X-Goog-Api-Key"), "ephemeral-secret");
      return Response.json({
        pageInfo: { totalResults: 101 },
        nextPageToken: offset + 50 < 101 ? String(offset + 50) : undefined,
        items: Array.from({ length: Math.min(50, 101 - offset) }, (_, i) => ({
          snippet: {
            playlistId: PL_A,
            position: offset + i,
            title: `Lecture ${offset + i + 1}`,
            resourceId: { videoId: vid((offset + i) % 50) },
          },
          status: { privacyStatus: offset + i === 1 ? "private" : "public" },
        })),
      });
    };

    const { modal, root } = mountModal(store, () => {}, okFetch);
    const urlInput = root.findByAriaLabel("Playlist URL")!;
    const keyInput = root.findByAriaLabel("YouTube Data API key")!;
    urlInput.value = `https://www.youtube.com/playlist?list=${PL_A}`;
    urlInput.trigger("input");
    keyInput.value = "ephemeral-secret";

    root.findButton("Preview URL")!.click();
    // Ephemeral password field is wiped synchronously before network settles
    assert.equal(keyInput.value, "");
    await flushTurn();
    await flushTurn();

    assert.equal(pageCalls, 3);
    assert.equal(store.listCourses().length, 0);
    assert.equal(JSON.stringify(store.getData()).includes("ephemeral-secret"), false);

    urlInput.value = "";
    urlInput.trigger("input");
    assert.equal(root.findButton("Save course"), undefined);
    assert.equal(store.listCourses().length, 0);
    pageCalls = 0;
    urlInput.value = `https://www.youtube.com/playlist?list=${PL_A}`;
    urlInput.trigger("input");
    keyInput.value = "ephemeral-secret";
    root.findButton("Preview URL")!.click();
    await flushTurn();
    await flushTurn();
    const titleInput = root.findByAriaLabel("Course title")!;
    titleInput.value = "Full 101 Course";
    titleInput.trigger("input");
    root.findButton("Save course")!.click();
    await flushTurn();

    assert.equal(store.listCourses().length, 1);
    assert.equal(store.listCourses()[0].entries.length, 101);
    assert.equal(store.listCourses()[0].title, "Full 101 Course");
    await store.setVideoStatus(vid(0), "watched");
    const snapshot = structuredClone(store.getData());
    modal.onClose();

    // Now simulate an interrupted / cancelled fetch for another playlist: existing library stays untouched
    let abortedSignal = false;
    let releaseFetch!: () => void;
    const hangingFetch: Window["fetch"] = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          abortedSignal = true;
          reject(new Error("Import cancelled."));
        });
        releaseFetch = () => reject(new Error("Network error"));
      });

    const second = mountModal(store, () => {}, hangingFetch);
    const url2 = second.root.findByAriaLabel("Playlist URL")!;
    const key2 = second.root.findByAriaLabel("YouTube Data API key")!;
    url2.value = `https://www.youtube.com/playlist?list=${PL_B}`;
    url2.trigger("input");
    key2.value = "second-secret";

    second.root.findButton("Preview URL")!.click();
    assert.equal(key2.value, "");
    second.root.findButton("Cancel")!.click();
    releaseFetch?.();
    await flushTurn();

    assert.equal(abortedSignal, true);
    assert.deepEqual(store.getData(), snapshot);
    second.modal.onClose();
  });

  it("preserves custom course titles on reimport, avoids double renders while keeping title editor focus, and requires confirmation to remove a course while retaining videos/notes/progress", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();

    const { modal, root } = mountModal(store, () => {});
    const jsonArea = root.findByAriaLabel("Playlist export JSON")!;

    // 1. Import initial course with a custom student title
    jsonArea.value = JSON.stringify({
      id: PL_A,
      title: "Upstream Default Title",
      entries: [
        { id: vid(10), title: "Lecture 1" },
        { id: vid(11), title: "Lecture 2" },
      ],
    });
    jsonArea.trigger("input");
    root.findButton("Preview JSON")!.click();

    const titleInput = root.findByAriaLabel("Course title")!;
    titleInput.value = "My Custom Seminar Title";
    titleInput.trigger("input");

    // Count saved-courses container empty() calls during save -> must render once (no double render)
    const coursesContainer = root.findAll((el) => el.cls.has("ot-courses-saved"))[0]!;
    let coursesRenders = 0;
    const origCoursesEmpty = coursesContainer.empty.bind(coursesContainer);
    coursesContainer.empty = () => {
      coursesRenders += 1;
      origCoursesEmpty();
    };

    root.findButton("Save course")!.click();
    await flushTurn();
    assert.equal(coursesRenders, 1);
    assert.equal(store.listCourses()[0]?.title, "My Custom Seminar Title");

    await store.linkVideoNote(vid(10), "Notes/Lecture-1.md");

    // 2. Reimport same playlist ID with a different upstream title: custom title is preserved in preview
    jsonArea.value = JSON.stringify({
      id: PL_A,
      title: "New Upstream Title",
      playlist_count: 3,
      entries: [
        { id: vid(10), title: "Lecture 1" },
        { id: vid(11), title: "Lecture 2" },
        { id: vid(12), title: "Lecture 3" },
      ],
    });
    jsonArea.trigger("input");
    root.findButton("Preview JSON")!.click();

    const reimportTitleInput = root.findByAriaLabel("Course title")!;
    assert.equal(reimportTitleInput.value, "My Custom Seminar Title");

    // Toggling a watched checkbox renders saved courses once and keeps the exact same Course title input element mounted!
    coursesRenders = 0;
    const checkbox = root.findAll(
      (el) =>
        el.tagName === "INPUT" &&
        el.type === "checkbox" &&
        el.attrs.get("data-video-id") === vid(10),
    )[0]!;
    checkbox.click();
    await flushTurn();

    assert.equal(coursesRenders, 1);
    assert.equal(root.findByAriaLabel("Course title"), reimportTitleInput);
    assert.equal(reimportTitleInput.value, "My Custom Seminar Title");

    root.findButton("Reimport course")!.click();
    await flushTurn();
    assert.equal(store.listCourses()[0]?.title, "My Custom Seminar Title");
    assert.equal(store.listCourses()[0]?.entries.length, 3);

    // Direct store.importCourse with fallback playlist-ID title also preserves custom title
    await store.importCourse({
      id: PL_A,
      title: PL_A,
      entries: store.listCourses()[0]!.entries,
    });
    assert.equal(store.listCourses()[0]?.title, "My Custom Seminar Title");

    // 3. Confirmed two-step course removal retains saved videos, notes, and watched progress
    root.findButton("Remove")!.click();
    assert.equal(store.listCourses().length, 1);
    root.findButton("Keep course")!.click();
    assert.equal(root.findButton("Confirm remove"), undefined);
    assert.equal(store.listCourses().length, 1);

    coursesRenders = 0;
    root.findButton("Remove")!.click();
    assert.equal(coursesRenders, 1);
    coursesRenders = 0;
    root.findButton("Confirm remove")!.click();
    await flushTurn();

    assert.equal(coursesRenders, 1);
    assert.equal(store.listCourses().length, 0);
    assert.equal(store.getVideo(vid(10))?.watchStatus, "watched");
    assert.equal(store.getVideo(vid(10))?.notePath, "Notes/Lecture-1.md");
    assert.ok(store.getVideo(vid(12)));

    modal.onClose();

    const reloaded = new OpenTubeStore(adapter);
    await reloaded.load();
    assert.equal(reloaded.listCourses().length, 0);
    assert.equal(reloaded.getVideo(vid(10))?.watchStatus, "watched");
    assert.equal(reloaded.getVideo(vid(10))?.notePath, "Notes/Lecture-1.md");
  });

  it("keeps public and unlisted lesson IDs with unavailable-looking titles through CourseModal API preview, save, and reload", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();

    const apiFetch: Window["fetch"] = async () =>
      Response.json({
        pageInfo: { totalResults: 3 },
        items: [
          {
            snippet: {
              playlistId: PL_A,
              position: 0,
              title: "Deleted video",
              resourceId: { videoId: vid(21) },
            },
            status: { privacyStatus: "public" },
          },
          {
            snippet: {
              playlistId: PL_A,
              position: 1,
              title: "Private video",
              resourceId: { videoId: vid(22) },
            },
            status: { privacyStatus: "unlisted" },
          },
          {
            snippet: {
              playlistId: PL_A,
              position: 2,
              title: "Private video",
              resourceId: { videoId: vid(23) },
            },
            status: { privacyStatus: "private" },
          },
        ],
      });

    const { modal, root } = mountModal(store, () => {}, apiFetch);
    const urlInput = root.findByAriaLabel("Playlist URL")!;
    const keyInput = root.findByAriaLabel("YouTube Data API key")!;
    urlInput.value = `https://www.youtube.com/playlist?list=${PL_A}`;
    urlInput.trigger("input");
    keyInput.value = "ephemeral-api-key";
    root.findButton("Preview URL")!.click();
    assert.equal(keyInput.value, "");
    await flushTurn();

    root.findButton("Save course")!.click();
    await flushTurn();
    modal.onClose();

    const reopened = new OpenTubeStore(adapter);
    await reopened.load();
    assert.deepEqual(reopened.listCourses()[0]?.entries, [
      { id: vid(21), title: "Deleted video" },
      { id: vid(22), title: "Private video" },
      { id: null, title: "Private video" },
    ]);
    assert.ok(reopened.getVideo(vid(21)));
    assert.ok(reopened.getVideo(vid(22)));
    assert.equal(reopened.getVideo(vid(23)), undefined);
  });
});
