import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCourse } from "../src/services/courses";
import {
  runCourseCaptions,
  type CourseCaptionCounts,
  type CourseCaptionEntry,
} from "../src/services/courseCaptions";
import { MemoryVaultAdapter } from "../src/services/noteService";
import { TranscriptError } from "../src/services/transcriptError";
import { pathFor } from "../src/services/transcripts";
import {
  YtDlpCaptionDownloader,
  type DesktopTempWorkspace,
  type YtDlpProcessRunInput,
  type YtDlpRuntimeAdapter,
} from "../src/services/ytDlpCaptions";
import { CaptionPrefsStore } from "../src/storage/captionPrefs";

const VID_1 = "VidCourse01";
const VID_2 = "VidCourse02";
const VID_3 = "VidCourse03";
const VID_4 = "VidCourse04";
const VID_5 = "VidCourse05";
const VID_6 = "VidCourse06";

const SAMPLE_EN_VTT = `WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:04.500
Welcome to the course caption lecture.
`;

function createMemoryHost() {
  const map = new Map<string, unknown>();
  return {
    host: {
      loadLocalStorage: (k: string) => map.get(k),
      saveLocalStorage: (k: string, v: unknown) => {
        map.set(k, structuredClone(v));
      },
    },
  };
}

function createInMemoryYtDlpAdapter(opts: {
  desktop?: boolean;
  missingBinary?: boolean;
  onRun?: (
    input: YtDlpProcessRunInput,
    files: Map<string, string>,
  ) => Promise<{ exitCode: number | null; stdout?: string; stderr?: string }>;
}): {
  adapter: YtDlpRuntimeAdapter;
  calls: YtDlpProcessRunInput[];
} {
  const calls: YtDlpProcessRunInput[] = [];
  const workspaceFiles = new Map<string, Map<string, string>>();
  let seq = 0;

  const adapter: YtDlpRuntimeAdapter = {
    isDesktop: () => opts.desktop ?? true,
    async verifyExecutable() {
      if (opts.missingBinary) throw new TranscriptError("trMissingTool");
    },
    async createTempWorkspace(): Promise<DesktopTempWorkspace> {
      const dir = `/tmp/mock-course-vtt-${++seq}`;
      const files = new Map<string, string>();
      workspaceFiles.set(dir, files);
      return {
        dir,
        async listVttFiles(videoId: string) {
          return [...files.keys()].filter(
            (name) => name.startsWith(`${videoId}.`) && name.endsWith(".vtt"),
          );
        },
        async readVttUtf8(filename: string) {
          const content = files.get(filename);
          if (content === undefined) throw new TranscriptError("trUnreadable");
          return content;
        },
        async clearVttFiles() {
          files.clear();
        },
        async cleanup() {
          files.clear();
          workspaceFiles.delete(dir);
        },
      };
    },
    async runProcess(input: YtDlpProcessRunInput) {
      calls.push(input);
      const files = workspaceFiles.get(input.cwd) ?? new Map<string, string>();
      const res = opts.onRun
        ? await opts.onRun(input, files)
        : { exitCode: 0, stdout: "", stderr: "" };
      return {
        exitCode: res.exitCode,
        stdout: res.stdout ?? "",
        stderr: res.stderr ?? "",
      };
    },
  };

  return { adapter, calls };
}

describe("Course Sequential Caption Retrieval (runCourseCaptions)", () => {
  it("runs strictly sequentially, reports immutable progress snapshots, skips invalid and duplicate IDs, continues on missing captions, and handles per-video errors", async () => {
    const entries: readonly CourseCaptionEntry[] = [
      { id: VID_1, title: "Lesson 1: Intro" },
      { id: null, title: "Unavailable lesson" },
      { title: "Omitted ID lesson" },
      { id: "", title: "Empty ID" },
      { id: "bad", title: "Too short" },
      { id: ` ${VID_2} `, title: "Whitespace-padded ID" },
      { id: "constructor", title: "Prototype key collision" },
      { id: VID_2, title: "Lesson 2: Existing" },
      { id: VID_1, title: "Lesson 1: Intentional repeat" },
      { id: VID_3, title: "Lesson 3: No captions" },
      { id: VID_3, title: "Lesson 3: Duplicate after missing captions" },
      { id: VID_4, title: "Lesson 4: Per-video download error" },
      { id: VID_5, title: "Lesson 5: Generic unexpected error" },
      { id: VID_6, title: "Lesson 6: Final downloaded" },
    ];

    const controller = new AbortController();
    const seenCalls: Array<{ id: string; title: string; sameSignal: boolean }> = [];
    const events: string[] = [];
    const snapshots: CourseCaptionCounts[] = [];
    let inFlight = 0;
    let maxConcurrent = 0;

    const result = await runCourseCaptions(
      entries,
      async (id, title, sig) => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        events.push(`start:${id}`);
        seenCalls.push({ id, title, sameSignal: sig === controller.signal });
        await new Promise<void>((resolve) => setImmediate(resolve));
        try {
          if (id === VID_1 || id === VID_6) {
            return { status: "downloaded" };
          }
          if (id === VID_2) {
            return { status: "exists" };
          }
          if (id === VID_3) {
            throw new TranscriptError("trNoCaptions");
          }
          if (id === VID_4) {
            throw new TranscriptError("trDownloadFailed");
          }
          throw new Error("Transient parse glitch");
        } finally {
          events.push(`end:${id}`);
          inFlight -= 1;
        }
      },
      controller.signal,
      (counts) => {
        events.push(`progress:${counts.downloaded + counts.existing + counts.unavailable + counts.skipped + counts.failed}`);
        snapshots.push(counts);
      },
    );

    assert.equal(maxConcurrent, 1);
    assert.deepEqual(
      seenCalls.map((c) => [c.id, c.title, c.sameSignal]),
      [
        [VID_1, "Lesson 1: Intro", true],
        [VID_2, "Lesson 2: Existing", true],
        [VID_3, "Lesson 3: No captions", true],
        [VID_4, "Lesson 4: Per-video download error", true],
        [VID_5, "Lesson 5: Generic unexpected error", true],
        [VID_6, "Lesson 6: Final downloaded", true],
      ],
    );

    // Every download completes and emits progress before the next download starts
    assert.deepEqual(events, [
      `start:${VID_1}`,
      `end:${VID_1}`,
      "progress:1",
      "progress:2",
      "progress:3",
      "progress:4",
      "progress:5",
      "progress:6",
      "progress:7",
      `start:${VID_2}`,
      `end:${VID_2}`,
      "progress:8",
      "progress:9",
      `start:${VID_3}`,
      `end:${VID_3}`,
      "progress:10",
      "progress:11",
      `start:${VID_4}`,
      `end:${VID_4}`,
      "progress:12",
      `start:${VID_5}`,
      `end:${VID_5}`,
      "progress:13",
      `start:${VID_6}`,
      `end:${VID_6}`,
      "progress:14",
    ]);

    const expectedFinal: CourseCaptionCounts = {
      total: 14,
      downloaded: 2,
      existing: 1,
      unavailable: 1,
      skipped: 8,
      failed: 2,
      cancelled: false,
    };
    assert.deepEqual(result, expectedFinal);
    assert.equal(snapshots.length, 14);
    assert.deepEqual(snapshots[0], {
      total: 14,
      downloaded: 1,
      existing: 0,
      unavailable: 0,
      skipped: 0,
      failed: 0,
      cancelled: false,
    });
    assert.deepEqual(snapshots.at(-1), result);
    assert.notEqual(snapshots.at(-1), result);
  });

  it("halts immediately on HTTP 429 rate limit without attempting subsequent lessons", async () => {
    const entries: readonly CourseCaptionEntry[] = [
      { id: VID_1, title: "Lesson 1" },
      { id: VID_2, title: "Lesson 2 (429)" },
      { id: VID_3, title: "Lesson 3 (must not run)" },
    ];
    const attempted: string[] = [];
    const snapshots: CourseCaptionCounts[] = [];

    const result = await runCourseCaptions(
      entries,
      async (id) => {
        attempted.push(id);
        if (id === VID_2) {
          throw new TranscriptError("trRateLimit");
        }
        return { status: "downloaded" };
      },
      new AbortController().signal,
      (counts) => snapshots.push(counts),
    );

    assert.deepEqual(attempted, [VID_1, VID_2]);
    assert.deepEqual(result, {
      reason: new TranscriptError("trRateLimit"),
      total: 3,
      downloaded: 1,
      existing: 0,
      unavailable: 0,
      skipped: 0,
      failed: 1,
      cancelled: false,
    });
    assert.equal(snapshots.length, 2);
    assert.deepEqual(snapshots.at(-1), result);
  });

  it("halts immediately when caption downloads are disabled or unconfigured", async () => {
    const disabledCodes = [
      "trPermission",
      "trDesktopOnly",
      "trInvalidTool",
      "trMissingTool",
    ] as const;

    for (const code of disabledCodes) {
      const attempted: string[] = [];
      const snapshots: CourseCaptionCounts[] = [];
      const result = await runCourseCaptions(
        [
          { id: null, title: "Unavailable slot" },
          { id: VID_1, title: "Lesson 1" },
          { id: VID_2, title: "Lesson 2" },
        ],
        async (id) => {
          attempted.push(id);
          throw new TranscriptError(code);
        },
        new AbortController().signal,
        (counts) => snapshots.push(counts),
      );

      assert.deepEqual(attempted, [VID_1], `Expected halt on ${code}`);
      assert.deepEqual(result, {
        reason: new TranscriptError(code),
        total: 3,
        downloaded: 0,
        existing: 0,
        unavailable: 0,
        skipped: 1,
        failed: 1,
        cancelled: false,
      });
      assert.deepEqual(snapshots.at(-1), result);
    }
  });

  it("halts on pre-aborted signal, mid-flight cancellation, and between-lesson cancellation without counting cancelled work as failed", async () => {
    const entries: readonly CourseCaptionEntry[] = [
      { id: VID_1, title: "Lesson 1" },
      { id: VID_2, title: "Lesson 2" },
      { id: VID_3, title: "Lesson 3" },
    ];

    // 1. Pre-aborted signal makes zero download attempts
    const preAborted = new AbortController();
    preAborted.abort();
    let preCalls = 0;
    const preSnapshots: CourseCaptionCounts[] = [];
    const preResult = await runCourseCaptions(
      entries,
      async () => {
        preCalls += 1;
        return { status: "downloaded" };
      },
      preAborted.signal,
      (counts) => preSnapshots.push(counts),
    );
    assert.equal(preCalls, 0);
    assert.deepEqual(preResult, {
      total: 3,
      downloaded: 0,
      existing: 0,
      unavailable: 0,
      skipped: 0,
      failed: 0,
      cancelled: true,
    });
    assert.equal(preSnapshots.length, 1);
    assert.deepEqual(preSnapshots[0], preResult);

    // 2. Mid-flight cancellation rejecting with TranscriptError("trCancelled")
    const midController = new AbortController();
    const midAttempted: string[] = [];
    const midSnapshots: CourseCaptionCounts[] = [];
    const midResult = await runCourseCaptions(
      entries,
      async (id, _title, sig) => {
        midAttempted.push(id);
        if (id === VID_2) {
          midController.abort();
          if (sig.aborted) {
            throw new TranscriptError("trCancelled");
          }
        }
        return { status: "downloaded" };
      },
      midController.signal,
      (counts) => midSnapshots.push(counts),
    );
    assert.deepEqual(midAttempted, [VID_1, VID_2]);
    assert.deepEqual(midResult, {
      total: 3,
      downloaded: 1,
      existing: 0,
      unavailable: 0,
      skipped: 0,
      failed: 0,
      cancelled: true,
    });
    assert.deepEqual(midSnapshots.at(-1), midResult);

    // 3. Cancellation triggered between lessons (inside progress callback) before an invalid entry
    const betweenController = new AbortController();
    const betweenSnapshots: CourseCaptionCounts[] = [];
    const betweenResult = await runCourseCaptions(
      [
        { id: VID_1, title: "Lesson 1" },
        { id: null, title: "Unavailable slot that must not be counted after cancel" },
        { id: VID_2, title: "Lesson 2" },
      ],
      async () => ({ status: "exists" }),
      betweenController.signal,
      (counts) => {
        betweenSnapshots.push(counts);
        if (counts.existing === 1 && !counts.cancelled) {
          betweenController.abort();
        }
      },
    );
    assert.deepEqual(betweenResult, {
      total: 3,
      downloaded: 0,
      existing: 1,
      unavailable: 0,
      skipped: 0,
      failed: 0,
      cancelled: true,
    });
    assert.deepEqual(betweenSnapshots.at(-1), betweenResult);
  });

  it("integrates cleanly with parseCourse entries and YtDlpCaptionDownloader offline in memory", async () => {
    const playlistId = `PL${"a".repeat(32)}`;
    const course = parseCourse(
      JSON.stringify({
        _type: "playlist",
        id: playlistId,
        title: "Fluid Mechanics",
        playlist_count: 5,
        entries: [
          { id: VID_1, title: "Lecture 1", playlist_index: 1, availability: "public" },
          { id: null, title: "[Private video]", playlist_index: 2, availability: "private" },
          { id: VID_2, title: "Lecture 2 (Already Saved)", playlist_index: 3, availability: "public" },
          { id: VID_1, title: "Lecture 1 (Review Repeat)", playlist_index: 4, availability: "public" },
          { id: VID_3, title: "Lecture 3 (No Captions)", playlist_index: 5, availability: "public" },
        ],
      }),
    );

    const vault = new MemoryVaultAdapter();
    await vault.create(pathFor(VID_2), "# Existing local transcript\n");

    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);
    prefs.update({
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "en",
      autoDownloadOnOpen: false,
    });

    const sim = createInMemoryYtDlpAdapter({
      onRun: async (input, files) => {
        if (input.args.at(-1)?.endsWith(VID_1) && input.args.includes("--write-subs")) {
          files.set(`${VID_1}.en.vtt`, SAMPLE_EN_VTT);
        }
        return { exitCode: 0 };
      },
    });

    const downloader = new YtDlpCaptionDownloader(
      () => vault,
      () => prefs.get(),
      { adapter: sim.adapter },
    );

    const snapshots: CourseCaptionCounts[] = [];
    const summary = await runCourseCaptions(
      course.entries,
      (id, title, sig) => downloader.download(id, title, { signal: sig }),
      new AbortController().signal,
      (counts) => snapshots.push(counts),
    );

    assert.deepEqual(summary, {
      total: 5,
      downloaded: 1,
      existing: 1,
      unavailable: 1,
      skipped: 2,
      failed: 0,
      cancelled: false,
    });
    assert.equal(await vault.exists(pathFor(VID_1)), true);
    assert.equal(await vault.read(pathFor(VID_2)), "# Existing local transcript\n");
    assert.equal(await vault.exists(pathFor(VID_3)), false);
    assert.deepEqual(snapshots.at(-1), summary);
  });
});
