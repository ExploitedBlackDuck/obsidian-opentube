import { isRecord, isValidSafeVideoId } from "./courseRules";
import { TranscriptError, transcriptErrors } from "./transcriptError";

export interface CourseCaptionEntry {
  readonly id?: string | null;
  readonly title: string;
}

export type CourseCaptionDownloadStatus = "downloaded" | "exists";

export interface CourseCaptionDownloadResult {
  readonly status: CourseCaptionDownloadStatus;
}

export type CourseCaptionDownloader = (
  id: string,
  title: string,
  signal: AbortSignal,
) => Promise<CourseCaptionDownloadResult>;

export interface CourseCaptionCounts {
  total: number;
  downloaded: number;
  existing: number;
  unavailable: number;
  skipped: number;
  failed: number;
  cancelled: boolean;
  reason?: TranscriptError;
}

export type CourseCaptionProgressCallback = (
  counts: CourseCaptionCounts,
) => void;

type TranscriptErrorCode = keyof typeof transcriptErrors;

const DISABLED_ERROR_CODES: ReadonlySet<TranscriptErrorCode> = new Set([
  "trDesktopOnly",
  "trPermission",
  "trInvalidTool",
  "trMissingTool",
]);

function getTranscriptErrorCode(err: unknown): TranscriptErrorCode | null {
  if (err instanceof TranscriptError) {
    return err.code;
  }
  if (
    isRecord(err) &&
    typeof err.code === "string" &&
    Object.prototype.hasOwnProperty.call(transcriptErrors, err.code)
  ) {
    return err.code as TranscriptErrorCode;
  }
  return null;
}

function isCancellationError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (getTranscriptErrorCode(err) === "trCancelled") return true;
  if (err instanceof Error && err.name === "AbortError") return true;
  if (isRecord(err) && err.name === "AbortError") return true;
  return false;
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const done = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort",done);
      resolve();
    };
    const timer = window.setTimeout(done,ms);
    signal.addEventListener("abort",done,{once:true});
    if (signal.aborted) done();
  });
}

/**
 * Retrieves captions sequentially across course lesson entries.
 * - Skips invalid and duplicate video IDs without invoking `download`.
 * - Continues on missing captions (`trNoCaptions`, counted as `unavailable`) and per-lesson errors (`failed`).
 * - Halts immediately on rate limit (`trRateLimit`), disabled/unavailable tool configuration, or cancellation.
 */
export async function runCourseCaptions(
  entries: readonly CourseCaptionEntry[],
  download: CourseCaptionDownloader,
  signal?: AbortSignal,
  progress?: CourseCaptionProgressCallback,
  interval = 1200,
): Promise<CourseCaptionCounts> {
  const items = Array.from(entries);
  const activeSignal = signal ?? new AbortController().signal;
  const seenIds = new Set<string>();

  const counts: CourseCaptionCounts = {
    total: items.length,
    downloaded: 0,
    existing: 0,
    unavailable: 0,
    skipped: 0,
    failed: 0,
    cancelled: false,
  };

  const emitProgress = (): void => {
    progress?.({ ...counts });
  };

  if (activeSignal.aborted) {
    counts.cancelled = true;
    emitProgress();
    return { ...counts };
  }

  let next = 0;
  let failures = 0;
  for (const entry of items) {
    if (activeSignal.aborted) {
      counts.cancelled = true;
      emitProgress();
      break;
    }

    const rawId = entry.id;
    if (
      typeof rawId !== "string" ||
      !isValidSafeVideoId(rawId) ||
      seenIds.has(rawId)
    ) {
      counts.skipped += 1;
      emitProgress();
      continue;
    }

    seenIds.add(rawId);
    const title = typeof entry.title === "string" ? entry.title : "";

    const delay = next - Date.now();
    if (delay > 0) await pause(delay, activeSignal);
    if (activeSignal.aborted) {
      counts.cancelled = true;
      emitProgress();
      break;
    }
    let result: CourseCaptionDownloadResult;
    try {
      result = await download(rawId, title, activeSignal);
    } catch (err) {
      if (isCancellationError(err, activeSignal)) {
        counts.cancelled = true;
        emitProgress();
        break;
      }

      const code = getTranscriptErrorCode(err);
      if (code === "trExists") {
        counts.existing++;
        emitProgress();
        continue;
      }
      next = Date.now() + interval;
      if (code === "trNoCaptions") {
        failures = 0;
        counts.unavailable += 1;
        emitProgress();
        continue;
      }

      counts.failed += 1;
      if (
        ++failures >= 3 || code === "trSignIn" ||
        code === "trRateLimit" ||
        (code !== null && DISABLED_ERROR_CODES.has(code))
      ) {
        counts.reason = err instanceof TranscriptError ? err : new TranscriptError(code ?? "trDownloadFailed");
        emitProgress();
        break;
      }
      emitProgress();
      continue;
    }

    if (result && result.status === "downloaded") {
      counts.downloaded += 1;
      failures = 0;
      next = Date.now() + interval;
    } else if (result && result.status === "exists") {
      counts.existing += 1;
    } else {
      counts.failed += 1;
    }
    emitProgress();
  }

  return { ...counts };
}
