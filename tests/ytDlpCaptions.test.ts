import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import esbuild from "esbuild";
import { MemoryVaultAdapter } from "../src/services/noteService";
import { TranscriptError } from "../src/services/transcriptError";
import { pathFor, readTranscript, saveTranscript } from "../src/services/transcripts";
import {
  buildYtDlpCaptionArgs,
  validateYtDlpExecutablePath,
  YtDlpCaptionDownloader,
  type DesktopTempWorkspace,
  type YtDlpProcessRunInput,
  type YtDlpRuntimeAdapter,
} from "../src/services/ytDlpCaptions";
import { CaptionPrefsStore } from "../src/storage/captionPrefs";
import { exportLibraryJson } from "../src/storage/importExport";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { actionMessage } from "../src/ui/i18n";
import { __setTestLanguage } from "./__mocks__/obsidian";

const VID_EN = "VidEn000001";
const VID_DE = "VidDe000002";

const SAMPLE_MANUAL_EN_VTT = `WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:04.500
Welcome to the creator's manual English lecture.

00:01:23.250 --> 00:01:27.000
Watch the airflow above the heated plate.
`;

const SAMPLE_AUTO_DE_VTT = `WEBVTT
Kind: captions
Language: de

00:00:05.000 --> 00:00:08.500
Willkommen zur automatischen deutschen Untertitelung.

00:02:10.000 --> 00:02:14.000
Hier messen wir die Strömung im Labor.
`;

function createMemoryHost() {
  const map = new Map<string, unknown>();
  return {
    map,
    host: {
      loadLocalStorage: (k: string) => map.get(k),
      saveLocalStorage: (k: string, v: unknown) => {
        map.set(k, structuredClone(v));
      },
    },
  };
}

function createSyntheticAdapter(opts: {
  desktop?: boolean;
  missingBinary?: boolean;
  onRun?: (
    input: YtDlpProcessRunInput,
    files: Map<string, string>,
  ) => Promise<{ exitCode: number | null; stdout?: string; stderr?: string }>;
}): {
  adapter: YtDlpRuntimeAdapter;
  calls: YtDlpProcessRunInput[];
  cleanedDirs: string[];
  activeDirs: Set<string>;
} {
  const calls: YtDlpProcessRunInput[] = [];
  const cleanedDirs: string[] = [];
  const activeDirs = new Set<string>();
  let seq = 0;

  const adapter: YtDlpRuntimeAdapter = {
    isDesktop: () => opts.desktop ?? true,
    async verifyExecutable() {
      if (opts.missingBinary) throw new TranscriptError("trMissingTool");
    },
    async createTempWorkspace(): Promise<DesktopTempWorkspace> {
      const dir = `/tmp/mock-ot-vtt-${++seq}`;
      activeDirs.add(dir);
      const files = new Map<string, string>();
      (adapter as any).__lastFiles = files;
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
          activeDirs.delete(dir);
          cleanedDirs.push(dir);
        },
      };
    },
    async runProcess(input: YtDlpProcessRunInput) {
      calls.push(input);
      const files: Map<string, string> = (adapter as any).__lastFiles;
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

  return { adapter, calls, cleanedDirs, activeDirs };
}

describe("Feature 3: Desktop Optional yt-dlp Timed Caption Downloads", () => {
  it("stores permission, executable path, language, and auto-fetch strictly in device-local storage (never in data.json or backups)", async () => {
    const { map, host } = createMemoryHost();
    const prefsStore = new CaptionPrefsStore(host);
    assert.deepEqual(prefsStore.get(), {
      permitted: false,
      executablePath: "",
      language: "en",
      autoDownloadOnOpen: false,
    });

    // Cannot enable autoDownloadOnOpen while permitted is false
    prefsStore.update({ autoDownloadOnOpen: true, executablePath: "/opt/homebrew/bin/yt-dlp" });
    assert.equal(prefsStore.get().autoDownloadOnOpen, false);

    prefsStore.update({
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "de",
      autoDownloadOnOpen: true,
    });
    assert.deepEqual(prefsStore.get(), {
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "de",
      autoDownloadOnOpen: true,
    });

    // Reloading from same device host restores settings; revoking permission clears autoDownloadOnOpen
    const reloadedPrefs = new CaptionPrefsStore(host);
    assert.equal(reloadedPrefs.get().permitted, true);
    assert.equal(reloadedPrefs.get().language, "de");
    assert.equal(reloadedPrefs.get().autoDownloadOnOpen, true);
    reloadedPrefs.update({ permitted: false });
    assert.equal(reloadedPrefs.get().autoDownloadOnOpen, false);
    assert.ok(map.size > 0);

    // Vault data.json and JSON backups never include local executable paths or permission flags
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const backup = exportLibraryJson(store.getData());
    assert.equal(backup.includes("yt-dlp"), false);
    assert.equal(backup.includes("autoDownloadOnOpen"), false);
  });

  it("enforces strict executable path, fixed CLI arguments, no shell/cookies/configs/plugins/playlists/media, and rejects mobile or unpermitted runs", async () => {
    // Valid local POSIX and Windows drive-letter yt-dlp paths
    assert.equal(
      validateYtDlpExecutablePath(" /opt/homebrew/bin/yt-dlp "),
      "/opt/homebrew/bin/yt-dlp",
    );
    assert.equal(
      validateYtDlpExecutablePath("C:\\Tools\\yt-dlp\\yt-dlp.exe"),
      "C:\\Tools\\yt-dlp\\yt-dlp.exe",
    );
    assert.equal(
      validateYtDlpExecutablePath("/usr/local/bin/yt-dlp_macos"),
      "/usr/local/bin/yt-dlp_macos",
    );

    // Rejects relative paths, arbitrary binaries, traversal, NUL/newlines, and UNC network shares
    for (const badPath of [
      "yt-dlp",
      "./yt-dlp",
      "/usr/local/../bin/yt-dlp",
      "/bin/sh",
      "/usr/bin/curl",
      "C:\\Windows\\System32\\cmd.exe",
      "\\\\attacker\\share\\yt-dlp.exe",
      "//attacker/share/yt-dlp",
      "/opt/homebrew/bin/yt-dlp\n--exec",
      "/opt/homebrew/bin/yt-dlp\0",
    ]) {
      assert.throws(
        () => validateYtDlpExecutablePath(badPath),
        (err: unknown) => err instanceof TranscriptError && err.code === "trInvalidTool",
        `Expected ${JSON.stringify(badPath)} to be rejected`,
      );
    }

    // Fixed arguments verification
    const manualEnArgs = buildYtDlpCaptionArgs(VID_EN, "en", "manual");
    for (const requiredFlag of [
      "--ignore-config",
      "--no-plugin-dirs",
      "--no-cache-dir",
      "--no-cookies",
      "--no-mark-watched",
      "--no-playlist",
      "--skip-download",
      "--abort-on-error",
      "--write-subs",
      "--no-write-auto-subs",
      "--sub-format",
      "vtt",
    ]) {
      assert.equal(manualEnArgs.includes(requiredFlag), true, `Missing ${requiredFlag}`);
    }
    assert.equal(manualEnArgs.at(-2), "--");
    assert.equal(manualEnArgs.at(-1), `https://www.youtube.com/watch?v=${VID_EN}`);

    const autoDeArgs = buildYtDlpCaptionArgs(VID_DE, "de", "auto");
    assert.equal(autoDeArgs.includes("--no-write-subs"), true);
    assert.equal(autoDeArgs.includes("--write-auto-subs"), true);
    assert.equal(autoDeArgs[autoDeArgs.indexOf("--sub-langs") + 1], "de");

    // Mobile runtime rejection
    const vault = new MemoryVaultAdapter();
    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);
    prefs.update({ permitted: true, executablePath: "/opt/homebrew/bin/yt-dlp" });
    const mobileSim = createSyntheticAdapter({ desktop: false });
    const mobileDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: mobileSim.adapter,
    });
    assert.equal(mobileDl.isAvailable(), false);
    await assert.rejects(
      () => mobileDl.download(VID_EN, "Title"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trDesktopOnly",
    );
    assert.equal(mobileSim.calls.length, 0);

    // Unpermitted rejection
    prefs.update({ permitted: false });
    const desktopSim = createSyntheticAdapter({ desktop: true });
    const unpermittedDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: desktopSim.adapter,
    });
    await assert.rejects(
      () => unpermittedDl.download(VID_EN, "Title"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trPermission",
    );
    assert.equal(desktopSim.calls.length, 0);
  });

  it("prefers manual WebVTT captions, falls back to automatic captions, checks existing files before request and save, never overwrites, and deduplicates concurrent requests", async () => {
    const vault = new MemoryVaultAdapter();
    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);
    prefs.update({
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "en",
      autoDownloadOnOpen: false,
    });

    // Case 1: Manual creator captions exist -> stops after step 1 without requesting automatic captions!
    const manualSim = createSyntheticAdapter({
      onRun: async (input, files) => {
        if (input.args.includes("--write-subs")) {
          files.set(`${VID_EN}.en-US.vtt`, SAMPLE_MANUAL_EN_VTT);
        }
        return { exitCode: 0 };
      },
    });
    const dl1 = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: manualSim.adapter,
    });
    const res1 = await dl1.download(VID_EN, "Airflow Lecture");
    assert.deepEqual(res1, {
      status: "downloaded",
      source: "manual",
      path: pathFor(VID_EN),
    });
    assert.equal(manualSim.calls.length, 1);
    assert.equal(manualSim.cleanedDirs.length, 1);
    assert.equal(manualSim.activeDirs.size, 0);

    const savedDoc1 = readTranscript(pathFor(VID_EN), await vault.read(pathFor(VID_EN)));
    assert.equal(savedDoc1.title, "Airflow Lecture");
    assert.equal(savedDoc1.cues[1]?.start, 83);
    assert.match(savedDoc1.cues[1]?.text ?? "", /airflow/);

    // Repeat call for existing file makes ZERO process invocations and never overwrites edited Markdown!
    await vault.modify(pathFor(VID_EN), "# Custom Edited Transcript\n");
    const resExisting = await dl1.download(VID_EN, "New Title");
    assert.deepEqual(resExisting, { status: "exists", path: pathFor(VID_EN) });
    assert.equal(manualSim.calls.length, 1);
    assert.equal(await vault.read(pathFor(VID_EN)), "# Custom Edited Transcript\n");

    // Case 2: No manual captions -> falls back to automatic German captions, and deduplicates 3 concurrent requests!
    prefs.update({ language: "de" });
    let releaseRun!: () => void;
    const gate = new Promise<void>((r) => {
      releaseRun = r;
    });
    const autoSim = createSyntheticAdapter({
      onRun: async (input, files) => {
        await gate;
        if (input.args.includes("--write-auto-subs")) {
          files.set(`${VID_DE}.de.vtt`, SAMPLE_AUTO_DE_VTT);
        }
        return { exitCode: 0 };
      },
    });
    const dl2 = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: autoSim.adapter,
    });

    const p1 = dl2.download(VID_DE, "Strömungslabor");
    const p2 = dl2.download(VID_DE, "Strömungslabor");
    const p3 = dl2.download(VID_DE, "Strömungslabor");
    releaseRun();

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.deepEqual(r1, { status: "downloaded", source: "auto", path: pathFor(VID_DE) });
    assert.deepEqual(r2, r1);
    assert.deepEqual(r3, r1);
    // 1 manual check + 1 auto fallback = 2 process runs total across all 3 concurrent callers!
    assert.equal(autoSim.calls.length, 2);
    assert.equal(autoSim.cleanedDirs.length, 1);
    assert.equal(autoSim.activeDirs.size, 0);

    const savedDe = readTranscript(pathFor(VID_DE), await vault.read(pathFor(VID_DE)));
    assert.equal(savedDe.cues[1]?.start, 130);
    assert.match(savedDe.cues[1]?.text ?? "", /Strömung/);

    // Case 3: Concurrent manual creation while download is in-flight -> pre-save check preserves user's file without overwriting!
    const vidRace = "VidRc000003";
    const raceSim = createSyntheticAdapter({
      onRun: async (_input, files) => {
        await saveTranscript(vault, {
          id: vidRace,
          title: "User Manual Paste Won Race",
          cues: [{ start: 5, text: "My own caption" }],
        });
        files.set(`${vidRace}.de.vtt`, SAMPLE_AUTO_DE_VTT);
        return { exitCode: 0 };
      },
    });
    const dlRace = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: raceSim.adapter,
    });
    const raceRes = await dlRace.download(vidRace, "Late Download");
    assert.deepEqual(raceRes, { status: "exists", path: pathFor(vidRace) });
    const keptDoc = readTranscript(pathFor(vidRace), await vault.read(pathFor(vidRace)));
    assert.equal(keptDoc.title, "User Manual Paste Won Race");
  });

  it("handles missing binary, HTTP 429 rate limit, unavailable captions, malformed VTT, timeout, output cap, and cancellation using real isolated temp directories with guaranteed cleanup", async (t) => {
    const binDir = await mkdtemp(join(tmpdir(), "ot-fake-ytdlp-bin-"));
    t.after(() => rm(binDir, { recursive: true, force: true }));
    const fakeYtDlp = join(binDir, "yt-dlp");

    const vault = new MemoryVaultAdapter();
    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);

    // 1. Missing binary path -> trMissingTool
    prefs.update({
      permitted: true,
      executablePath: join(binDir, "yt-dlp"),
      language: "en",
    });
    // Generous normal budget (10s) prevents load-induced 800ms flakes on real subprocess spawns;
    // deliberate timeout behavior is tested separately below with a dedicated short-budget instance.
    let testNow = Date.now();
    const realDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      timing: { now: () => testNow, spacingMs: 0 },
      timeoutMs: 10_000,
      maxOutputBytes: 4096,
    });
    await assert.rejects(
      () => realDl.download("VidMs000001", "Missing Tool"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trMissingTool",
    );

    // The following fixture is a POSIX shell script. Windows needs a native test executable.
    if (process.platform === "win32") {
      t.diagnostic("Skipped POSIX subprocess fixture on Windows. Run the native caption checklist.");
      return;
    }

    // Helper to write a local offline executable script named "yt-dlp" and track temp cwd cleanup
    const markerDir = await mkdtemp(join(tmpdir(), "ot-cwd-markers-"));
    t.after(() => rm(markerDir, { recursive: true, force: true }));
    const { readFile } = await import("node:fs/promises");

    async function writeMockScript(body: string) {
      await writeFile(fakeYtDlp, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      await chmod(fakeYtDlp, 0o755);
    }

    async function waitForMarkerContent(markerPath: string, maxWaitMs = 5_000): Promise<string> {
      const deadline = Date.now() + maxWaitMs;
      while (Date.now() < deadline) {
        try {
          const val = (await readFile(markerPath, "utf8")).trim();
          if (val.length > 0) return val;
        } catch {
          // Wait for child process to write readiness file
        }
        await new Promise<void>((r) => setTimeout(r, 10));
      }
      throw new Error(`Timed out waiting for subprocess readiness marker: ${markerPath}`);
    }

    // 2. Real spawn success + verifies isolated temp directory was deleted after completion
    await writeMockScript(`
echo "$PWD" > "${markerDir}/last_cwd.txt"
cat << 'EOF' > "VidOk000001.en.vtt"
WEBVTT

00:00:02.000 --> 00:00:05.000
Real offline child_process caption test.
EOF
exit 0
`);
    const okRes = await realDl.download("VidOk000001", "Offline Spawn Lecture");
    assert.equal(okRes.status, "downloaded");
    const usedTempCwd = (await readFile(join(markerDir, "last_cwd.txt"), "utf8")).trim();
    assert.ok(usedTempCwd.includes("opentube-vtt-"));
    await assert.rejects(() => stat(usedTempCwd)); // Guaranteed deleted!

    // 3. HTTP 429 rate limit (even with a valid-looking partial VTT written!) -> trRateLimit without second step, no save, temp dir cleaned
    await writeMockScript(`
echo "$PWD" > "${markerDir}/ratelimit_cwd.txt"
cat << 'EOF' > "VidRl000002.en.vtt"
WEBVTT

00:00:01.000 --> 00:00:03.000
Partial valid-looking VTT written before HTTP 429 abort
EOF
echo "ERROR: Unable to download video subtitles: HTTP Error 429: Too Many Requests" >&2
exit 1
`);
    await assert.rejects(
      () => realDl.download("VidRl000002", "Rate Limited"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trRateLimit",
    );
    assert.equal(await vault.exists(pathFor("VidRl000002")), false);
    const rlCwd = (await readFile(join(markerDir, "ratelimit_cwd.txt"), "utf8")).trim();
    await assert.rejects(() => stat(rlCwd));

    testNow += 4 * 3600000; // Advance beyond the simulated 429.
    // 4. No captions in selected language -> trNoCaptions
    await writeMockScript(`exit 0`);
    await assert.rejects(
      () => realDl.download("VidNc000003", "No Captions"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trNoCaptions",
    );

    // 5. Malformed WebVTT file -> trRange / trTiming, no vault file written
    await writeMockScript(`
cat << 'EOF' > "VidBd000004.en.vtt"
WEBVTT

00:00:10.000 --> 00:00:02.000
Reversed cue interval
EOF
exit 0
`);
    await assert.rejects(
      () => realDl.download("VidBd000004", "Malformed VTT"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trRange",
    );
    assert.equal(await vault.exists(pathFor("VidBd000004")), false);

    // 6. Excessive stdout flood (>4096 bytes configured cap) -> killed and throws trLarge
    await writeMockScript(`
yes "flooding-stdout-line-0123456789abcdef" | head -n 500
exit 0
`);
    await assert.rejects(
      () => realDl.download("VidFl000005", "Flood"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trLarge",
    );

    // 7. Deliberate short-budget timeout -> kills hung child process with trTimeout and cleans temp directory
    const timeoutMarker = join(markerDir, "timeout_cwd.txt");
    await writeMockScript(`
echo "$PWD" > "${timeoutMarker}"
exec sleep 30
`);
    const timeoutDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      timeoutMs: 120,
      maxOutputBytes: 4096,
    });
    await assert.rejects(
      () => timeoutDl.download("VidTo000007", "Deliberate Timeout"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trTimeout",
    );
    assert.equal(await vault.exists(pathFor("VidTo000007")), false);
    if ((await readdir(markerDir)).includes("timeout_cwd.txt")) {
      const timeoutCwd = (await readFile(timeoutMarker, "utf8")).trim();
      if (timeoutCwd) await assert.rejects(() => stat(timeoutCwd));
    }

    // 8. Cancellation synchronized on child readiness -> kills child process immediately and cleans temp directory
    const cancelMarker = join(markerDir, "cancel_cwd.txt");
    await writeMockScript(`
echo "$PWD" > "${cancelMarker}"
exec sleep 30
`);
    const abortCtrl = new AbortController();
    const cancelPromise = realDl.download("VidCn000006", "Cancelled", {
      signal: abortCtrl.signal,
    });
    const cancelCwd = await waitForMarkerContent(cancelMarker);
    assert.ok(cancelCwd.includes("opentube-vtt-"));
    abortCtrl.abort();
    await assert.rejects(
      () => cancelPromise,
      (err: unknown) => err instanceof TranscriptError && err.code === "trCancelled",
    );
    assert.equal(await vault.exists(pathFor("VidCn000006")), false);
    await assert.rejects(() => stat(cancelCwd));
  });

  it("keeps mobile esbuild bundle 100% free of Node APIs while preserving desktop bundle checks", async () => {
    const commonExternal = [
      "obsidian",
      "electron",
      "@codemirror/autocomplete",
      "@codemirror/collab",
      "@codemirror/commands",
      "@codemirror/language",
      "@codemirror/lint",
      "@codemirror/search",
      "@codemirror/state",
      "@codemirror/view",
      "@lezer/common",
      "@lezer/highlight",
      "@lezer/tree",
      ...builtinModules,
      ...builtinModules.map((m) => `node:${m}`),
    ];

    // 1. Mobile build in-memory (write: false)
    const mobileBuild = await esbuild.build({
      entryPoints: ["src/main.ts"],
      bundle: true,
      write: false,
      external: commonExternal,
      format: "cjs",
      supported: { "dynamic-import": false },
      target: "es2020",
      treeShaking: true,
      minify: true,
      metafile: true,
      define: { OT_MOBILE: "true" },
    });

    const mobileText = mobileBuild.outputFiles[0]!.text;
    const mobileExternals = new Set(
      Object.values(mobileBuild.metafile!.outputs).flatMap((o) =>
        o.imports.filter((i) => i.external).map((i) => i.path),
      ),
    );
    assert.deepEqual([...mobileExternals], ["obsidian"]);
    assert.equal(
      /child_process|node:fs|node:os|node:path|\/usr\/bin\/open|require\(["'](?!obsidian["'])/.test(
        mobileText,
      ),
      false,
    );

    // 2. Desktop build in-memory (write: false)
    const desktopBuild = await esbuild.build({
      entryPoints: ["src/main.ts"],
      bundle: true,
      write: false,
      external: commonExternal,
      format: "cjs",
      supported: { "dynamic-import": false },
      target: "es2020",
      treeShaking: true,
      minify: true,
      metafile: true,
      define: { OT_MOBILE: "false" },
    });

    const desktopInputs = Object.keys(desktopBuild.metafile!.inputs);
    assert.equal(
      desktopInputs.every((f) => f.startsWith("src/") && !f.includes("/node_modules/")),
      true,
    );
    const desktopExternals = [
      ...new Set(
        Object.values(desktopBuild.metafile!.outputs).flatMap((o) =>
          o.imports.filter((i) => i.external).map((i) => i.path),
        ),
      ),
    ].sort();
    assert.deepEqual(desktopExternals, [
      "node:child_process",
      "node:fs/promises",
      "node:os",
      "node:path",
      "obsidian",
    ]);
  });

  it("never downloads captions on refresh or browsing, keeps auto-fetch off by default on open, fetches once on open when opted in, and preserves manual paste fallback on download failure", async () => {
    const OpenTubePlugin = (await import("../src/main")).default;
    const { HostRateLimiter } = await import("../src/network/rateLimiter");
    const { queryVideos } = await import("../src/services/queryService");
    const { RefreshService } = await import("../src/services/refreshService");
    const { TranscriptModal } = await import("../src/ui/transcriptModal");
    const { TFile } = await import("obsidian");

    const vaultFiles = new Map<string, string>();
    const makeFile = (p: string) =>
      Object.assign(Object.create(TFile.prototype) as InstanceType<typeof TFile>, {
        path: p,
        extension: "md",
      });
    const app = {
      vault: {
        getAbstractFileByPath: (p: string) => (vaultFiles.has(p) ? makeFile(p) : null),
        read: async (f: InstanceType<typeof TFile>) => vaultFiles.get(f.path) ?? "",
        create: async (p: string, txt: string) => {
          vaultFiles.set(p, txt);
        },
        createFolder: async () => {},
        getMarkdownFiles: () => [...vaultFiles.keys()].map(makeFile),
        process: async (f: InstanceType<typeof TFile>, fn: (t: string) => string) => {
          const next = fn(vaultFiles.get(f.path) ?? "");
          vaultFiles.set(f.path, next);
          return next;
        },
      },
      workspace: {},
    };

    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);
    prefs.update({
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "en",
      autoDownloadOnOpen: false, // Default OFF!
    });

    let shouldFailDownload = false;
    const sim = createSyntheticAdapter({
      onRun: async (input, files) => {
        if (shouldFailDownload) {
          return { exitCode: 1, stderr: "ERROR: HTTP Error 429: Too Many Requests" };
        }
        if (input.args.includes("--write-subs")) {
          files.set(`${VID_EN}.en.vtt`, SAMPLE_MANUAL_EN_VTT);
        }
        return { exitCode: 0 };
      },
    });

    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    await store.updateSettings({ dualFeed: false });
    const chId = "UC" + "z".repeat(22);
    await store.addChannel({ id: chId, title: "Physics Lab" });

    const plugin = Object.create(OpenTubePlugin.prototype) as InstanceType<typeof OpenTubePlugin>;
    (plugin as any).app = app;
    plugin.store = store;
    plugin.captionPrefs = prefs;
    const vaultAdapter = new MemoryVaultAdapter();
    // Mirror vaultAdapter <-> vaultFiles for TranscriptModal
    const origCreate = vaultAdapter.create.bind(vaultAdapter);
    vaultAdapter.create = async (p, c) => {
      await origCreate(p, c);
      vaultFiles.set(p, c);
    };
    vaultAdapter.exists = async (p) => vaultFiles.has(p);
    vaultAdapter.read = async (p) => vaultFiles.get(p) ?? "";
    let clock = Date.now();
    plugin.captionDownloader = new YtDlpCaptionDownloader(
      () => vaultAdapter,
      () => prefs.get(),
      { adapter: sim.adapter, timing: { now: () => clock } },
    );

    // 1. Feed refresh and library browsing NEVER trigger yt-dlp caption downloads even if autoDownloadOnOpen is later enabled
    prefs.update({ autoDownloadOnOpen: true });
    const limiter = new HostRateLimiter({
      maxConcurrentRequests: 1,
      minHostRequestIntervalMs: 100,
      now: () => 1000,
      sleep: async () => {},
    });
    const refreshSvc = new RefreshService(
      store,
      {
        get: async (url) => ({
          url,
          status: 200,
          headers: {},
          text: `<feed><yt:channelId>${chId}</yt:channelId><title>Physics Lab</title><entry><yt:videoId>${VID_EN}</yt:videoId><title>Airflow</title></entry></feed>`,
        }),
      },
      limiter,
    );
    await refreshSvc.refreshAll();
    assert.equal(queryVideos(store.getData(), { sidebarSection: "all" }).length, 1);
    assert.equal(sim.calls.length, 0);

    // 2. With autoDownloadOnOpen = false (default), opening a video makes ZERO caption requests
    prefs.update({ autoDownloadOnOpen: false });
    plugin.maybeAutoDownloadCaptionsOnOpen({ id: VID_EN, title: "Airflow" });
    await new Promise<void>((r) => setImmediate(r));
    assert.equal(sim.calls.length, 0);

    // 3. TranscriptModal "Download transcript" failure leaves manual paste fallback working!
    function makeSimpleDom(): any {
      const mk = (tag: string, opts?: any): any => {
        const attrs = new Map<string, string>(Object.entries(opts?.attr ?? {}));
        const node: any = {
          tagName: tag.toUpperCase(),
          text: opts?.text ?? "",
          textContent: opts?.text ?? "",
          value: opts?.value ?? opts?.attr?.value ?? "",
          disabled: false,
          hidden: false,
          readOnly: false,
          children: [] as any[],
          onclick: undefined as undefined | (() => unknown),
          createEl(t: string, o?: any) {
            const c = mk(t, o);
            node.children.push(c);
            if (node.tagName === "SELECT" && t.toUpperCase() === "OPTION" && !node.value) {
              node.value = c.value;
            }
            return c;
          },
          createDiv(o?: any) {
            return node.createEl("div", o);
          },
          empty() {
            node.children = [];
            node.text = "";
            node.textContent = "";
          },
          addClass() {},
          focus() {},
          findAll(pred: (n: any) => boolean): any[] {
            const out: any[] = [];
            const walk = (x: any) => {
              if (pred(x)) out.push(x);
              for (const ch of x.children) walk(ch);
            };
            walk(node);
            return out;
          },
          findButton(lbl: string) {
            return node.findAll((x: any) => x.tagName === "BUTTON" && x.text === lbl)[0];
          },
        };
        return node;
      };
      return mk("div");
    }

    shouldFailDownload = true;
    const modal = new TranscriptModal(plugin, { id: VID_DE, title: "Manual Fallback Video" }, true);
    const root = makeSimpleDom();
    (modal as any).contentEl = root;
    (modal as any).setTitle = () => {};
    await modal.onOpen();

    root.findButton("Download transcript")!.onclick!();
    for (let i = 0; i < 6; i += 1) await new Promise<void>((r) => setImmediate(r));
    assert.equal(vaultFiles.has(pathFor(VID_DE)), false);

    // Manual paste fallback right in the same form succeeds cleanly!
    const textarea = root.findAll((x: any) => x.tagName === "TEXTAREA")[0]!;
    textarea.value = "0:15 Manual pasted fallback caption";
    root.findButton("Save Markdown")!.onclick!();
    for (let i = 0; i < 6; i += 1) await new Promise<void>((r) => setImmediate(r));
    assert.equal(vaultFiles.has(pathFor(VID_DE)), true);
    modal.onClose();

    // 4. With autoDownloadOnOpen = true, opening a missing-transcript video fetches ONCE, and reopening reuses offline file!
    assert.equal(plugin.captionDownloader.shouldAutoDownloadOnOpen(), false);
    clock += 4 * 3600000;
    shouldFailDownload = false;
    sim.calls.length = 0;
    prefs.update({ autoDownloadOnOpen: true });
    let readyCount = 0;
    plugin.maybeAutoDownloadCaptionsOnOpen({ id: VID_EN, title: "Airflow" }, () => {
      readyCount += 1;
    });
    for (let i = 0; i < 8; i += 1) await new Promise<void>((r) => setImmediate(r));
    assert.equal(readyCount, 1);
    assert.equal(sim.calls.length, 1);
    assert.equal(vaultFiles.has(pathFor(VID_EN)), true);

    // Reopening the same video makes ZERO extra yt-dlp calls (offline reuse!)
    plugin.maybeAutoDownloadCaptionsOnOpen({ id: VID_EN, title: "Airflow" });
    for (let i = 0; i < 6; i += 1) await new Promise<void>((r) => setImmediate(r));
    assert.equal(sim.calls.length, 1);
  });

  it("rejects nonzero or null exits and fatal errors even when a valid-looking partial VTT file exists, and only falls back to auto on clean manual exit with no captions", async () => {
    const vault = new MemoryVaultAdapter();
    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);
    prefs.update({
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "en",
    });

    const failureCases: Array<{
      id: string;
      exitCode: number | null;
      stderr?: string;
      stdout?: string;
      expectedCode: "trDownloadFailed" | "trRateLimit" | "trSignIn";
    }> = [
      { id: "VidEx000005", exitCode: 1, stderr: "ERROR: Sign in to confirm you're not a bot", expectedCode: "trSignIn" },
      {
        id: "VidEx000001",
        exitCode: 1,
        stderr: "WARNING: interrupted write",
        expectedCode: "trDownloadFailed",
      },
      {
        id: "VidEx000002",
        exitCode: null,
        stderr: "",
        expectedCode: "trDownloadFailed",
      },
      {
        id: "VidEx000003",
        exitCode: 0,
        stderr: "ERROR: Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests",
        expectedCode: "trRateLimit",
      },
      {
        id: "VidEx000004",
        exitCode: 0,
        stderr: "ERROR: Unable to download video subtitles: connection reset",
        expectedCode: "trDownloadFailed",
      },
    ];

    for (const tc of failureCases) {
      const sim = createSyntheticAdapter({
        onRun: async (_input, files) => {
          // Even though a valid-looking VTT file is written on disk during manual attempt,
          // nonzero/null exit or fatal stderr MUST abort before accepting the file or falling back to auto!
          files.set(`${tc.id}.en.vtt`, SAMPLE_MANUAL_EN_VTT);
          return {
            exitCode: tc.exitCode,
            stderr: tc.stderr ?? "",
            stdout: tc.stdout ?? "",
          };
        },
      });
      const dl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
        adapter: sim.adapter,
      });
      await assert.rejects(
        () => dl.download(tc.id, "Partial Caption Failure"),
        (err: unknown) => err instanceof TranscriptError && err.code === tc.expectedCode,
      );
      // Must NOT fall back to auto on failed manual run
      assert.equal(sim.calls.length, 1);
      // Guaranteed temp dir cleanup and zero vault writes
      assert.equal(sim.activeDirs.size, 0);
      assert.equal(sim.cleanedDirs.length, 1);
      assert.equal(await vault.exists(pathFor(tc.id)), false);
    }

    // Conversely, clean exitCode === 0 with 0 manual captions DOES fall back to auto,
    // and if auto then exits nonzero even after writing partial VTT, it still rejects and cleans up!
    const autoFailId = "VidEx000005";
    const autoFailSim = createSyntheticAdapter({
      onRun: async (input, files) => {
        if (input.args.includes("--write-subs")) {
          return {
            exitCode: 0,
            stdout: `[info] ${autoFailId}: There are no subtitles for the requested languages`,
          };
        }
        files.set(`${autoFailId}.en.vtt`, SAMPLE_MANUAL_EN_VTT);
        return { exitCode: 1 };
      },
    });
    const autoFailDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: autoFailSim.adapter,
    });
    await assert.rejects(
      () => autoFailDl.download(autoFailId, "Auto Partial Failure"),
      (err: unknown) => err instanceof TranscriptError && err.code === "trDownloadFailed",
    );
    assert.equal(autoFailSim.calls.length, 2);
    assert.equal(autoFailSim.activeDirs.size, 0);
    assert.equal(await vault.exists(pathFor(autoFailId)), false);
  });

  it("isolates concurrent English/German requests for the same ID with localized conflict errors, keeps same-language coalescing, and rejects wrong-language VTT output", async () => {
    const vault = new MemoryVaultAdapter();
    const { host } = createMemoryHost();
    const prefs = new CaptionPrefsStore(host);
    prefs.update({
      permitted: true,
      executablePath: "/opt/homebrew/bin/yt-dlp",
      language: "en",
    });

    let releaseEn!: () => void;
    const enGate = new Promise<void>((r) => {
      releaseEn = r;
    });
    const sharedId = "VidLg000001";
    const langSim = createSyntheticAdapter({
      onRun: async (input, files) => {
        await enGate;
        if (input.args.includes("--write-subs")) {
          files.set(`${sharedId}.en.vtt`, SAMPLE_MANUAL_EN_VTT);
        }
        return { exitCode: 0 };
      },
    });
    const dl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: langSim.adapter,
    });

    // Two concurrent English callers coalesce onto the same flight
    const enCall1 = dl.download(sharedId, "Bilingual Seminar", { language: "en" });
    const enCall2 = dl.download(sharedId, "Bilingual Seminar", { language: "en" });

    // Concurrent German caller for the SAME video ID is rejected immediately with trLanguageConflict
    let conflictErr: unknown;
    try {
      await dl.download(sharedId, "Bilingual Seminar", { language: "de" });
    } catch (err) {
      conflictErr = err;
    }
    assert.ok(conflictErr instanceof TranscriptError);
    assert.equal(conflictErr.code, "trLanguageConflict");

    try {
      __setTestLanguage("en");
      assert.match(actionMessage(conflictErr), /another language is already running/i);
      __setTestLanguage("de-DE");
      assert.match(actionMessage(conflictErr), /anderen Sprache/i);
    } finally {
      __setTestLanguage(undefined);
    }

    // Releasing English completes both English waiters cleanly, saving one Markdown file without overwrite
    releaseEn();
    const [enRes1, enRes2] = await Promise.all([enCall1, enCall2]);
    assert.deepEqual(enRes1, { status: "downloaded", source: "manual", path: pathFor(sharedId) });
    assert.deepEqual(enRes2, enRes1);
    assert.equal(langSim.calls.length, 1);

    // Subsequent German call after completion respects single Markdown file per ID and never overwrites
    const afterRes = await dl.download(sharedId, "Bilingual Seminar", { language: "de" });
    assert.deepEqual(afterRes, { status: "exists", path: pathFor(sharedId) });
    const saved = readTranscript(pathFor(sharedId), await vault.read(pathFor(sharedId)));
    assert.match(saved.cues[0]?.text ?? "", /Welcome to the creator's manual English lecture/);

    // Wrong-language output rejection 1: filename tag does not match requested language (.en.vtt / .fr.vtt when "de" requested)
    const wrongFileId = "VidLg000002";
    const wrongFileSim = createSyntheticAdapter({
      onRun: async (_input, files) => {
        files.set(`${wrongFileId}.en.vtt`, SAMPLE_MANUAL_EN_VTT);
        files.set(`${wrongFileId}.fr.vtt`, SAMPLE_MANUAL_EN_VTT);
        return { exitCode: 0 };
      },
    });
    const wrongFileDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: wrongFileSim.adapter,
    });
    await assert.rejects(
      () => wrongFileDl.download(wrongFileId, "Wrong Language File", { language: "de" }),
      (err: unknown) => err instanceof TranscriptError && err.code === "trNoCaptions",
    );
    assert.equal(wrongFileSim.activeDirs.size, 0);
    assert.equal(await vault.exists(pathFor(wrongFileId)), false);

    // Wrong-language output rejection 2: filename says .de.vtt, but VTT header declares Language: en
    const wrongHeaderId = "VidLg000003";
    const wrongHeaderSim = createSyntheticAdapter({
      onRun: async (_input, files) => {
        files.set(`${wrongHeaderId}.de.vtt`, SAMPLE_MANUAL_EN_VTT);
        return { exitCode: 0 };
      },
    });
    const wrongHeaderDl = new YtDlpCaptionDownloader(() => vault, () => prefs.get(), {
      adapter: wrongHeaderSim.adapter,
    });
    await assert.rejects(
      () => wrongHeaderDl.download(wrongHeaderId, "Mislabeled Header", { language: "de" }),
      (err: unknown) => err instanceof TranscriptError && err.code === "trNoCaptions",
    );
    assert.equal(wrongHeaderSim.activeDirs.size, 0);
    assert.equal(await vault.exists(pathFor(wrongHeaderId)), false);
  });
});

describe("Caption request pacing", () => {
  const prefs = () => ({ permitted: true, executablePath: "/opt/homebrew/bin/yt-dlp",
    language: "en" as const, autoDownloadOnOpen: true });
  const hour = 3600000;

  it("stops concurrent videos after one 429, survives reload, preserves local files and expires", async () => {
    const vault = new MemoryVaultAdapter();
    const { host, map } = createMemoryHost();
    let now = 10000;
    const sim = createSyntheticAdapter({ onRun: async () => ({
      exitCode: 1, stderr: "ERROR: HTTP Error 429: Too Many Requests",
    }) });
    const create = () => new YtDlpCaptionDownloader(() => vault, prefs, {
      adapter: sim.adapter, timing: { now: () => now, storage: host, spacingMs: 0 }
    });
    const dl = create();
    const blocked = (err: unknown) => err instanceof TranscriptError &&
      err.code === "trRateLimit" && err.retryAt === 10000 + 4 * hour &&
      actionMessage(err).includes(new Date(err.retryAt).toLocaleString());
    await Promise.all([VID_EN, VID_DE].map(id => assert.rejects(dl.download(id, id), blocked)));
    assert.equal(sim.calls.length, 1);
    assert.deepEqual([...map.values()], [10000 + 4 * hour]);
    await vault.create(pathFor(VID_DE), "saved");
    now += 3 * hour;
    const reload = create();
    assert.equal(reload.shouldAutoDownloadOnOpen(), false);
    assert.equal((await reload.download(VID_DE, "saved")).status, "exists");
    await assert.rejects(reload.download(VID_EN, "retry"), blocked);
    assert.equal(sim.calls.length, 1);
    now += hour;
    assert.equal(reload.shouldAutoDownloadOnOpen(), true);
    await assert.rejects(reload.download(VID_EN, "retry"), { code: "trRateLimit" });
    assert.equal(sim.calls.length, 2);
    assert.equal(sim.activeDirs.size, 0);
  });

  it("caches unavailable tracks by language for background jobs only", async () => {
    let now = 100;
    const vault = new MemoryVaultAdapter();
    const sim = createSyntheticAdapter({ onRun: async () => ({ exitCode: 0 }) });
    const dl = new YtDlpCaptionDownloader(() => vault, prefs, {
      adapter: sim.adapter, timing: { now: () => now, spacingMs: 0 }
    });
    const run = (background = true, language: "en" | "de" = "en") =>
      assert.rejects(dl.download(VID_EN, "test", { background, language }), { code: "trNoCaptions" });
    await run(); await run();
    assert.equal(sim.calls.length, 2);
    await run(true, "de");
    assert.equal(sim.calls.length, 4);
    await run(false);
    assert.equal(sim.calls.length, 6);
    now += hour;
    await run();
    assert.equal(sim.calls.length, 8);
  });

  it("does not block on a lecture title or a recovered warning", async () => {
    const vault = new MemoryVaultAdapter();
    const sim = createSyntheticAdapter({ onRun: async (_, files) => {
      files.set(VID_EN + ".en.vtt", SAMPLE_MANUAL_EN_VTT);
      return { exitCode: 0, stdout: "[info] HTTP 429 lecture", stderr: "WARNING: HTTP Error 429" };
    } });
    const dl = new YtDlpCaptionDownloader(() => vault, prefs, { adapter: sim.adapter });
    assert.equal((await dl.download(VID_EN, "HTTP 429")).status, "downloaded");
    assert.equal(dl.shouldAutoDownloadOnOpen(), true);
  });

  it("can cancel a paced request without starting a process", async () => {
    const vault = new MemoryVaultAdapter();
    const sim = createSyntheticAdapter({ onRun: async () => ({ exitCode: 1 }) });
    const dl = new YtDlpCaptionDownloader(() => vault, prefs, { adapter: sim.adapter });
    await assert.rejects(dl.download(VID_EN, "first"), { code: "trDownloadFailed" });
    const c = new AbortController();
    const next = dl.download(VID_DE, "second", { signal: c.signal });
    await new Promise<void>(resolve => setImmediate(resolve));
    c.abort();
    await assert.rejects(next, { code: "trCancelled" });
    assert.equal(sim.calls.length, 1);
  });

  it("uses the manual lookup to choose only the original before a translation", async () => {
    for (const [table, expected] of [
      ["en\r\nen-orig\r\n", "en-orig"],
      ["en-GB-orig\nen-orig", "en-orig"],
      ["en-US-orig", "en-US-orig"],
      ["uk-orig\nen", "en"],
      ["en-orig-extra\nen-orig,en", "en"],
      ["NA", "en"],
    ] as const) {
      const vault = new MemoryVaultAdapter();
      const sim = createSyntheticAdapter({ onRun: async ({ args }, files) => {
        if (args.includes("--write-subs")) {
          assert.ok(args.includes("--no-simulate"));
          assert.equal(args[args.indexOf("--print") + 1], "%(automatic_captions)#l");
          return { exitCode: 0, stdout: table };
        }
        assert.equal(args[args.indexOf("--sub-langs") + 1], expected);
        files.set(VID_EN + "." + expected + ".vtt", SAMPLE_MANUAL_EN_VTT);
        return { exitCode: 0 };
      }});
      const dl = new YtDlpCaptionDownloader(() => vault, prefs, {
        adapter: sim.adapter, timing: { spacingMs: 0 }
      });
      assert.equal((await dl.download(VID_EN, "Test")).status, "downloaded");
      assert.equal(sim.calls.length, 2);
    }
    const args = buildYtDlpCaptionArgs(VID_DE, "de", "auto", "de-orig\nde");
    assert.equal(args[args.indexOf("--sub-langs") + 1], "de-orig");
  });

  it("cancels queued auto-open jobs but keeps an explicit request for the same video", async () => {
    for (const manual of [false,true]) {
      const vault = new MemoryVaultAdapter();
      const settings = prefs();
      let start!: () => void, finish!: () => void;
      const started = new Promise<void>(r => {start=r;});
      const gate = new Promise<void>(r => {finish=r;});
      const sim = createSyntheticAdapter({onRun: async ({args},files) => {
        const id = args[args.length-1].slice(-11);
        if (id === VID_EN) { start(); await gate; }
        files.set(id+".en.vtt",SAMPLE_MANUAL_EN_VTT);
        return {exitCode:0};
      }});
      const dl = new YtDlpCaptionDownloader(()=>vault,()=>settings,{adapter:sim.adapter,timing:{spacingMs:0}});
      const first = dl.download(VID_EN,"one",{background:true});
      await started;
      const queued = dl.download(VID_DE,"two",{background:true});
      const joined = manual ? dl.download(VID_DE,"two") : undefined;
      await new Promise(resolve=>setImmediate(resolve));
      settings.autoDownloadOnOpen=false;
      finish();
      await Promise.all([first,manual ? queued : assert.rejects(queued,{code:"trCancelled"}),joined]);
      assert.equal(sim.calls.length,manual ? 2 : 1);
      assert.equal(await vault.exists(pathFor(VID_DE)),manual);
    }
  });

  it("does not start fallback after auto-open permission changes", async () => {
    const vault = new MemoryVaultAdapter(), settings=prefs();
    const sim=createSyntheticAdapter({onRun:async()=>{settings.autoDownloadOnOpen=false;return {exitCode:0};}});
    const dl=new YtDlpCaptionDownloader(()=>vault,()=>settings,{adapter:sim.adapter,timing:{spacingMs:0}});
    await assert.rejects(dl.download(VID_EN,"test",{background:true}),{code:"trCancelled"});
    assert.equal(sim.calls.length,1);
    assert.equal(sim.activeDirs.size,0);
  });

  it("limits each request to one track, prefers regional manual and labels fallback captions", async () => {
    for (const [table,track,origin] of [
      ["en-orig\nOT-MANUAL:en-GB\nen-US","en-US",undefined],
      ["uk-orig\nen\nOT-MANUAL:NA","en","translated"],
      ["en\nOT-MANUAL:NA","en","unknown"],
      ["en\nen-GB-orig\nOT-MANUAL:NA","en-GB-orig",undefined],
      ["de-orig\nde\nOT-MANUAL:fr","",undefined],
    ] as const) {
      const vault = new MemoryVaultAdapter();
      const tracks:string[]=[];
      const sim=createSyntheticAdapter({onRun:async({args},files)=>{
        const lang=args[args.indexOf("--sub-langs")+1];
        tracks.push(lang);
        if(tracks.length===1) return {exitCode:0,stdout:table};
        assert.equal(args.includes("--write-subs"),track==="en-US");
        files.set(VID_EN+"."+lang+".vtt",SAMPLE_MANUAL_EN_VTT);
        return {exitCode:0};
      }});
      const dl=new YtDlpCaptionDownloader(()=>vault,prefs,{adapter:sim.adapter,timing:{spacingMs:0}});
      const result=dl.download(VID_EN,"test");
      if (!track) await assert.rejects(result,{code:"trNoCaptions"});
      else {
        await result;
        const path=pathFor(VID_EN);
        const doc=readTranscript(path,await vault.read(path));
        assert.equal(doc.origin,origin);
        assert.ok(doc.cues.length);
      }
      assert.deepEqual(tracks,track ? ["en",track] : ["en"]);
    }
    assert.equal(buildYtDlpCaptionArgs(VID_DE,"de","manual").includes("de"),true);
  });

  it("requests only one automatic language and disables network retries", () => {
    for (const lang of ["en", "de"] as const) {
      const args = buildYtDlpCaptionArgs(VID_EN, lang, "auto");
      assert.equal(args[args.indexOf("--sub-langs") + 1], lang);
      for (const flag of ["--retries", "--extractor-retries", "--fragment-retries"])
        assert.equal(args[args.indexOf(flag) + 1], "0");
    }
  });
});

it("stops a course on a 429 warning without a file and keeps the resume deadline", async () => {
  const { runCourseCaptions } = await import("../src/services/courseCaptions");
  const vault = new MemoryVaultAdapter();
  const sim = createSyntheticAdapter({ onRun: async () => ({
    exitCode: 0, stderr: "WARNING: HTTP Error 429: Too Many Requests"
  }) });
  const dl = new YtDlpCaptionDownloader(() => vault, () => ({
    permitted: true, autoDownloadOnOpen: true, language: "en",
    executablePath: "/opt/homebrew/bin/yt-dlp"
  }), { adapter: sim.adapter, timing: { now: () => 1000, spacingMs: 0 } });
  const result = await runCourseCaptions([VID_EN, VID_DE].map(id => ({ id, title: id })),
    (id, title, signal) => dl.download(id, title, { signal, background: true }));
  assert.equal(result.reason?.code, "trRateLimit");
  assert.equal(result.reason?.retryAt, 1000 + 4 * 3600000);
  assert.equal(sim.calls.length, 1);
  assert.equal(sim.activeDirs.size, 0);
  assert.equal(await vault.exists(pathFor(VID_EN)), false);
});
