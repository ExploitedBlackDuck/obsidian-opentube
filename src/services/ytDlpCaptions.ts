import { Platform } from "obsidian";
import { isValidVideoId } from "../security/urlValidator";
import type { CaptionDownloadPrefs, CaptionLanguage } from "../storage/captionPrefs";
import type { VaultFileAdapter } from "./noteService";
import { CaptionPacing, type CaptionTiming } from "./captionPacing";
import { TranscriptError } from "./transcriptError";
import { maxInput, parseTranscript, pathFor, saveTranscript } from "./transcripts";

declare const OT_MOBILE: boolean;

export const DEFAULT_YTDLP_TIMEOUT_MS = 30_000;
export const MAX_YTDLP_STDIO_BYTES = 256 * 1024;

export type CaptionDownloadResult =
  | { status: "exists"; path: string }
  | { status: "downloaded"; source: "manual" | "auto"; path: string };

export interface YtDlpProcessRunInput {
  executablePath: string;
  args: readonly string[];
  cwd: string;
  timeoutMs: number;
  maxOutputBytes: number;
  signal: AbortSignal;
}

export interface YtDlpProcessRunOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface DesktopTempWorkspace {
  dir: string;
  listVttFiles(videoId: string): Promise<string[]>;
  readVttUtf8(filename: string): Promise<string>;
  clearVttFiles(): Promise<void>;
  cleanup(): Promise<void>;
}

export interface YtDlpRuntimeAdapter {
  isDesktop(): boolean;
  verifyExecutable(executablePath: string): Promise<void>;
  createTempWorkspace(): Promise<DesktopTempWorkspace>;
  runProcess(input: YtDlpProcessRunInput): Promise<YtDlpProcessRunOutput>;
}

export function isDesktopCaptionSupported(desktopOverride?: boolean): boolean {
  if (OT_MOBILE) return false;
  if (desktopOverride !== undefined) return desktopOverride;
  return Boolean((Platform as { isDesktopApp?: boolean }).isDesktopApp);
}

/**
 * Validates that the user-configured path is a local absolute path to a yt-dlp binary
 * (blocking shell wrappers, arbitrary executables, relative paths, and UNC network shares).
 */
export function validateYtDlpExecutablePath(rawPath: string): string {
  if (typeof rawPath !== "string" || /[\0\r\n]/.test(rawPath)) {
    throw new TranscriptError("trInvalidTool");
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 1024) {
    throw new TranscriptError("trPermission");
  }
  // Reject UNC shares (\\server\... or //server/...) and require local POSIX or drive-letter absolute path
  const isPosixAbs = trimmed.startsWith("/") && !trimmed.startsWith("//");
  const isWinDriveAbs = /^[A-Za-z]:[\\/]/.test(trimmed);
  if (!isPosixAbs && !isWinDriveAbs) {
    throw new TranscriptError("trInvalidTool");
  }
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(trimmed)) {
    throw new TranscriptError("trInvalidTool");
  }
  const base = trimmed.split(/[\\/]/).pop() ?? "";
  if (!/^yt-dlp(?:_(?:macos|linux|x86|x64|arm64))?(?:\.exe)?$/i.test(base)) {
    throw new TranscriptError("trInvalidTool");
  }
  return trimmed;
}

function supportedTracks(language: CaptionLanguage) {
  return language === "de" ? ["de","de-DE","de-AT","de-CH"] : ["en","en-US","en-GB","en-CA","en-AU"];
}

export function buildYtDlpCaptionArgs(
  id: string,
  language: CaptionLanguage,
  mode: "manual" | "auto",
  trackIds = "",
): string[] {
  if (id !== id.trim() || !isValidVideoId(id)) {
    throw new TranscriptError("trId");
  }
  const tags = supportedTracks(language);
  const listed = new Set(trackIds.split(/\r?\n/).map(row => row.trim()));
  // Never pass a metadata value to the process. Only select from known IDs.
  const choices = mode === "auto" ? [...tags.map(tag => tag+"-orig"), ...tags] : tags;
  const selected = choices.find(tag => listed.has(tag)) ?? language;
  return [
    "--ignore-config",
    "--no-plugin-dirs",
    "--no-cache-dir",
    "--no-cookies",
    "--no-mark-watched",
    "--no-playlist",
    "--skip-download",
    "--abort-on-error",
    "--retries", "0",
    "--extractor-retries", "0",
    "--fragment-retries", "0",
    "--sleep-subtitles", "2",
    mode === "manual" ? "--write-subs" : "--no-write-subs",
    mode === "manual" ? "--no-write-auto-subs" : "--write-auto-subs",
    // Print only the track IDs, one per line. --print alone would simulate the download.
    ...(mode === "manual" ? ["--no-simulate", "--print", "%(automatic_captions)#l", "--print", "OT-MANUAL:%(subtitles)#l"] : []),
    "--sub-langs",
    selected,
    "--sub-format",
    "vtt",
    "-o",
    "%(id)s.%(ext)s",
    "--",
    `https://www.youtube.com/watch?v=${id}`,
  ];
}

function matchesLanguageTag(tag: string, language: CaptionLanguage): boolean {
  const norm = tag.trim().toLowerCase();
  return (
    norm === language ||
    norm.startsWith(`${language}-`) ||
    norm.startsWith(`${language}_`)
  );
}

function selectPreferredVttFile(
  files: readonly string[],
  id: string,
  language: CaptionLanguage,
): string | undefined {
  const prefix = `${id}.`;
  const candidates = files.filter((f) => {
    if (
      !f.startsWith(prefix) ||
      !f.toLowerCase().endsWith(".vtt") ||
      f.includes("/") ||
      f.includes("\\")
    ) {
      return false;
    }
    const langTag = f.slice(prefix.length, -4);
    return matchesLanguageTag(langTag, language);
  });
  if (candidates.length === 0) return undefined;

  const exact = `${id}.${language}.vtt`.toLowerCase();
  const regionalPrefix = `${id}.${language}-`.toLowerCase();

  return [...candidates].sort((a, b) => {
    const la = a.toLowerCase();
    const lb = b.toLowerCase();
    const rank = (name: string) =>
      name.endsWith("-orig.vtt") ? -1 : name === exact ? 0 : name.startsWith(regionalPrefix) ? 1 : 2;
    return rank(la) - rank(lb) || la.localeCompare(lb);
  })[0];
}

function hasConflictingVttLanguageHeader(
  rawVtt: string,
  language: CaptionLanguage,
): boolean {
  const normalized = rawVtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimStart();
  const headerBlock = normalized.split(/\n[ \t]*\n/, 1)[0] ?? "";
  for (const line of headerBlock.split("\n").slice(1)) {
    const match = /^[ \t]*Language[ \t]*:[ \t]*(\S+)/i.exec(line);
    if (match && !matchesLanguageTag(match[1], language)) {
      return true;
    }
  }
  return false;
}

function classifyProcessFailure({ stderr, stdout, exitCode }: YtDlpProcessRunOutput, hasFile: boolean): TranscriptError | null {
  // A successful download can include unrelated titles or recovered client warnings.
  const diagnostics = [stderr, stdout].join("\n");
  const combined = exitCode === 0 && hasFile
    ? diagnostics.split(/\r?\n/).filter(line => /^[ \t]*(?:ERROR|FATAL):/i.test(line)).join("\n")
    : [stderr, ...stdout.split(/\r?\n/).filter(line => /^[ \t]*(?:ERROR|FATAL|WARNING):/i.test(line))].join("\n");
  if (/(?:HTTP(?:\s+Error)?|status(?:\s+code)?|error)\s*429\b|\b429\b[^\n]*Too Many Requests|Too Many Requests/i.test(combined)) {
    return new TranscriptError("trRateLimit");
  }
  if (/Sign in to confirm you['’]?re not a bot|sign in to prove/i.test(combined)) return new TranscriptError("trSignIn");
  if (
    /Private video|Video unavailable|This video is private/i.test(combined) ||
    /^[ \t]*(?:ERROR|FATAL):/im.test(combined)
  ) {
    return new TranscriptError("trDownloadFailed");
  }
  return null;
}

function createDefaultDesktopAdapter(): YtDlpRuntimeAdapter {
  return {
    isDesktop() {
      return isDesktopCaptionSupported();
    },
    async verifyExecutable(executablePath: string): Promise<void> {
      if (OT_MOBILE) throw new TranscriptError("trDesktopOnly");
      const fsp = await import("node:fs/promises");
      let st;
      try {
        st = await fsp.stat(executablePath);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === "ENOENT" || code === "ENOTDIR") {
          throw new TranscriptError("trMissingTool");
        }
        throw new TranscriptError("trInvalidTool");
      }
      if (!st.isFile()) {
        throw new TranscriptError("trInvalidTool");
      }
    },
    async createTempWorkspace(): Promise<DesktopTempWorkspace> {
      if (OT_MOBILE) throw new TranscriptError("trDesktopOnly");
      const fsp = await import("node:fs/promises");
      const os = await import("node:os");
      const pathMod = await import("node:path");
      const dir = await fsp.mkdtemp(pathMod.join(os.tmpdir(), "opentube-vtt-"));

      return {
        dir,
        async listVttFiles(videoId: string): Promise<string[]> {
          const entries = await fsp.readdir(dir);
          const valid: string[] = [];
          for (const name of entries) {
            if (!name.startsWith(`${videoId}.`) || !name.toLowerCase().endsWith(".vtt")) {
              continue;
            }
            const fullPath = pathMod.join(dir, name);
            const lst = await fsp.lstat(fullPath);
            if (!lst.isFile() || lst.isSymbolicLink()) continue;
            if (lst.size > maxInput) {
              throw new TranscriptError("trLarge");
            }
            valid.push(name);
          }
          return valid;
        },
        async readVttUtf8(filename: string): Promise<string> {
          if (filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
            throw new TranscriptError("trPath");
          }
          const fullPath = pathMod.join(dir, filename);
          const lst = await fsp.lstat(fullPath);
          if (!lst.isFile() || lst.isSymbolicLink()) {
            throw new TranscriptError("trUnreadable");
          }
          if (lst.size > maxInput) {
            throw new TranscriptError("trLarge");
          }
          const bytes = await fsp.readFile(fullPath);
          if (bytes.byteLength > maxInput) {
            throw new TranscriptError("trLarge");
          }
          try {
            return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          } catch {
            throw new TranscriptError("trUtf");
          }
        },
        async clearVttFiles(): Promise<void> {
          const entries = await fsp.readdir(dir).catch(() => [] as string[]);
          for (const name of entries) {
            await fsp.rm(pathMod.join(dir, name), { force: true }).catch(() => {});
          }
        },
        async cleanup(): Promise<void> {
          await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
        },
      };
    },
    async runProcess(input: YtDlpProcessRunInput): Promise<YtDlpProcessRunOutput> {
      if (OT_MOBILE) throw new TranscriptError("trDesktopOnly");
      if (input.signal.aborted) throw new TranscriptError("trCancelled");
      const cp = await import("node:child_process");
      if (input.signal.aborted) throw new TranscriptError("trCancelled");

      return new Promise<YtDlpProcessRunOutput>((resolve, reject) => {
        const safeEnv: NodeJS.ProcessEnv = {};
        for (const key of ["PATH", "SYSTEMROOT", "WINDIR", "TMPDIR", "TEMP", "TMP"]) {
          if (typeof process !== "undefined" && process.env?.[key]) {
            safeEnv[key] = process.env[key];
          }
        }
        safeEnv.LC_ALL = "C.UTF-8";

        let settled = false;
        let totalBytes = 0;
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];

        const child = cp.spawn(input.executablePath, [...input.args], {
          cwd: input.cwd,
          shell: false,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
          env: safeEnv,
        });

        let killEscalation: number | undefined;
        let stopping: Error | undefined;
        const terminateChild = (reason: Error) => {
          if (settled || stopping) return;
          stopping = reason;
          child.stdout?.destroy();
          child.stderr?.destroy();
          try {
            child.kill("SIGTERM");
          } catch {
            // Ignore if already exited
          }
          killEscalation = window.setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {
              // Ignore
            }
          }, 500);
        };

        const finish = (err?: Error, out?: YtDlpProcessRunOutput) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          if (killEscalation) window.clearTimeout(killEscalation);
          input.signal.removeEventListener("abort", onAbort);
          if (err) reject(err);
          else resolve(out!);
        };

        const onAbort = () => {
          terminateChild(new TranscriptError("trCancelled"));
        };
        input.signal.addEventListener("abort", onAbort, { once: true });

        const timer = window.setTimeout(() => {
          terminateChild(new TranscriptError("trTimeout"));
        }, Math.max(1, input.timeoutMs));

        const onChunk = (target: Buffer[], chunk: Buffer | string) => {
          if (settled || stopping) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.byteLength;
          if (totalBytes > input.maxOutputBytes) {
            terminateChild(new TranscriptError("trLarge"));
            return;
          }
          target.push(buf);
        };

        child.stdout?.on("data", (c: Buffer) => onChunk(stdoutChunks, c));
        child.stderr?.on("data", (c: Buffer) => onChunk(stderrChunks, c));

        child.on("error", (err: NodeJS.ErrnoException) => {
          if (err?.code === "ENOENT" || err?.code === "ENOTDIR") {
            finish(new TranscriptError("trMissingTool"));
          } else if (err?.code === "EACCES") {
            finish(new TranscriptError("trInvalidTool"));
          } else {
            finish(new TranscriptError("trDownloadFailed"));
          }
        });

        child.on("close", (code) => {
          if (stopping) return finish(stopping);
          finish(undefined, {
            exitCode: code,
            stdout: Buffer.concat(stdoutChunks).toString("utf8"),
            stderr: Buffer.concat(stderrChunks).toString("utf8"),
          });
        });
      });
    },
  };
}

interface InFlightEntry {
  language: CaptionLanguage;
  promise: Promise<CaptionDownloadResult>;
  controller: AbortController;
  waiters: number;
  explicit: number;
}

export class YtDlpCaptionDownloader {
  private readonly inFlight = new Map<string, InFlightEntry>();
  private readonly adapter: YtDlpRuntimeAdapter;
  private readonly timeoutMs: number;
  private readonly maxOutputBytes: number;
  private disposed = false;
  private readonly pacing: CaptionPacing;

  constructor(
    private readonly getVault: () => VaultFileAdapter,
    private readonly getPrefs: () => CaptionDownloadPrefs,
    options?: {
      timing?: CaptionTiming;
      adapter?: YtDlpRuntimeAdapter;
      timeoutMs?: number;
      maxOutputBytes?: number;
    },
  ) {
    this.pacing = new CaptionPacing(options?.timing);
    this.adapter = options?.adapter ?? createDefaultDesktopAdapter();
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_YTDLP_TIMEOUT_MS;
    this.maxOutputBytes = options?.maxOutputBytes ?? MAX_YTDLP_STDIO_BYTES;
  }

  isAvailable(): boolean {
    const prefs = this.getPrefs();
    if (!this.adapter.isDesktop() || !prefs.permitted || !prefs.executablePath.trim()) {
      return false;
    }
    try {
      validateYtDlpExecutablePath(prefs.executablePath);
      return true;
    } catch {
      return false;
    }
  }

  shouldAutoDownloadOnOpen(): boolean {
    return !this.pacing.paused && this.isAvailable() && this.getPrefs().autoDownloadOnOpen;
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.inFlight.values()) {
      entry.controller.abort();
    }
    this.inFlight.clear();
  }

  async download(
    rawId: string,
    title: string,
    options?: { signal?: AbortSignal; language?: CaptionLanguage; background?: boolean; course?: boolean },
  ): Promise<CaptionDownloadResult> {
    if (this.disposed) throw new TranscriptError("trCancelled");
    if (!this.adapter.isDesktop()) {
      throw new TranscriptError("trDesktopOnly");
    }
    if (options?.signal?.aborted) {
      throw new TranscriptError("trCancelled");
    }

    const id = rawId.trim();
    if (id !== rawId || !isValidVideoId(id)) {
      throw new TranscriptError("trId");
    }

    const prefs = this.getPrefs();
    if (!prefs.permitted || !prefs.executablePath.trim()) {
      throw new TranscriptError("trPermission");
    }
    const executablePath = validateYtDlpExecutablePath(prefs.executablePath);
    const language: CaptionLanguage =
      options?.language === "de" || options?.language === "en"
        ? options.language
        : prefs.language;

    const vault = this.getVault();
    const targetPath = pathFor(id);

    // 1. Always check existing local Markdown transcript BEFORE any external request
    if (await vault.exists(targetPath)) {
      return { status: "exists", path: targetPath };
    }

    if (options?.signal?.aborted || this.disposed) throw new TranscriptError("trCancelled");
    // 2. Coalesce concurrent requests for the same (video ID, language), rejecting conflicting language requests
    let shared = this.inFlight.get(id);
    if (shared && shared.language !== language) {
      throw new TranscriptError("trLanguageConflict");
    }
    if (!shared) {
      const controller = new AbortController();
      const promise = this.pacing.run(
        id + ":" + language, !!options?.background, controller.signal,
        () => this.executeIsolatedDownload(vault, id, title, executablePath, language, controller.signal,
          () => !!shared?.explicit),
      ).finally(() => {
        this.inFlight.delete(id);
      });
      shared = { language, promise, controller, waiters: 0, explicit: 0 };
      this.inFlight.set(id, shared);
    }

    shared.waiters += 1;
    const activeShared = shared;
    const explicit = !options?.background || options.course;
    if (explicit) activeShared.explicit++;
    const release = () => {
      activeShared.waiters--;
      if (explicit) activeShared.explicit--;
    };
    const callerSignal = options?.signal;
    if (!callerSignal) {
      try {
        return await activeShared.promise;
      } finally {
        release();
      }
    }

    return new Promise<CaptionDownloadResult>((resolve, reject) => {
      let callerAborted = false;
      const onCallerAbort = () => {
        callerAborted = true;
        release();
        if (activeShared.waiters === 0) {
          // The last waiter must see cleanup finish before retrying this ID.
          activeShared.controller.abort();
          const cancelled = () => reject(new TranscriptError("trCancelled"));
          void activeShared.promise.then(cancelled, cancelled);
          return;
        }
        reject(new TranscriptError("trCancelled"));
      };

      if (callerSignal.aborted) onCallerAbort();
      else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      activeShared.promise.then(
        (res) => {
          callerSignal.removeEventListener("abort", onCallerAbort);
          if (!callerAborted) {
            release();
            resolve(res);
          }
        },
        (err) => {
          callerSignal.removeEventListener("abort", onCallerAbort);
          if (!callerAborted) {
            release();
            reject(err instanceof Error ? err : new TranscriptError("trDownloadFailed"));
          }
        },
      );
    });
  }

  private async executeIsolatedDownload(
    vault: VaultFileAdapter,
    id: string,
    title: string,
    executablePath: string,
    language: CaptionLanguage,
    signal: AbortSignal,
    hasExplicitRequest: () => boolean,
  ): Promise<CaptionDownloadResult> {
    const checkPermission = () => {
      const current = this.getPrefs();
      if (!hasExplicitRequest() && !current.autoDownloadOnOpen) throw new TranscriptError("trCancelled");
      if (!current.permitted || current.executablePath.trim() !== executablePath)
        throw new TranscriptError("trPermission");
    };
    checkPermission();
    await this.adapter.verifyExecutable(executablePath);
    if (signal.aborted) throw new TranscriptError("trCancelled");

    const targetPath = pathFor(id);
    if (await vault.exists(targetPath)) {
      return { status: "exists", path: targetPath };
    }

    let startedAt = Date.now();
    const workspace = await this.adapter.createTempWorkspace();
    try {
      let trackIds = "";
      let regional = "";
      let origin: "translated" | "unknown" | undefined;
      let chosenFile: string | undefined;
      let chosenSource: "manual" | "auto" = "manual";

      for (const pass of ["manual", "regional", "auto"] as const) {
        if (pass === "regional" && !regional) continue;
        const mode = pass === "auto" ? "auto" : "manual";
        if (signal.aborted) throw new TranscriptError("trCancelled");
        if (pass !== "manual") {
          await workspace.clearVttFiles();
          const before = Date.now();
          await this.pacing.beforeFallback(signal);
          startedAt += Date.now() - before;
          if (await vault.exists(targetPath)) return { status: "exists", path: targetPath };
        }
        if (signal.aborted) throw new TranscriptError("trCancelled");
        const remainingMs = this.timeoutMs - (Date.now() - startedAt);
        if (remainingMs <= 0) throw new TranscriptError("trTimeout");
        checkPermission();
        const args = buildYtDlpCaptionArgs(id, language, mode, pass === "regional" ? regional : trackIds);
        const proc = await this.adapter.runProcess({
          executablePath,
          args,
          cwd: workspace.dir,
          timeoutMs: remainingMs,
          maxOutputBytes: this.maxOutputBytes,
          signal,
        });

        const files = proc.exitCode === 0 ? await workspace.listVttFiles(id) : [];
        const fatal = classifyProcessFailure(proc, files.length > 0);
        if (fatal) throw fatal;

        if (proc.exitCode !== 0) {
          throw new TranscriptError("trDownloadFailed");
        }

        if (pass === "manual") {
          const [automatic, manual] = proc.stdout.split(/^OT-MANUAL:/m);
          trackIds = automatic;
          const available = new Set(manual?.split(/\r?\n/));
          regional = supportedTracks(language).slice(1).find(tag => available.has(tag)) ?? "";
          if (!files.length && !regional && manual !== undefined) {
            const auto = new Set(automatic.split(/\r?\n/));
            if (!supportedTracks(language).some(tag => auto.has(tag) || auto.has(tag + "-orig")))
              throw new TranscriptError("trNoCaptions");
          }
        }
        const picked = selectPreferredVttFile(files, id, language);
        if (picked) {
          chosenFile = picked;
          chosenSource = mode;
          if (mode === "auto" && !picked.endsWith("-orig.vtt")) {
            origin = /^[a-z]{2,3}(?:-[\w]+)*-orig\r?$/m.test(trackIds) ? "translated" : "unknown";
          }
          break;
        }
        if (files.length > 0) {
          throw new TranscriptError("trNoCaptions");
        }
      }

      if (!chosenFile) {
        throw new TranscriptError("trNoCaptions");
      }

      const rawVtt = await workspace.readVttUtf8(chosenFile);
      if (signal.aborted) throw new TranscriptError("trCancelled");
      if (hasConflictingVttLanguageHeader(rawVtt, language)) {
        throw new TranscriptError("trNoCaptions");
      }

      const cues = parseTranscript(rawVtt, chosenFile);
      if (!cues.some((c) => c.start !== null)) {
        throw new TranscriptError("trNoCaptions");
      }

      // 3. Recheck existing file right before save and NEVER overwrite
      if (await vault.exists(targetPath)) {
        return { status: "exists", path: targetPath };
      }

      const cleanTitle = (title.trim() || id).slice(0, 300);
      if (signal.aborted) throw new TranscriptError("trCancelled");
      const saved = await saveTranscript(vault, {
        id,
        title: cleanTitle,
        origin,
        cues,
      });

      if (!saved) return { status: "exists", path: targetPath };
      return {
        status: "downloaded",
        source: chosenSource,
        path: targetPath,
      };
    } finally {
      await workspace.cleanup();
    }
  }
}
