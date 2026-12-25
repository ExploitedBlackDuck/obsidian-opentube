import { requestUrl, type RequestUrlParam } from "obsidian";
import { isPlaylist } from "../security/urlValidator";
import {
  MAX_PLAYLIST_POST_BODY_CHARS,
  MAX_PLAYLIST_RESPONSE_CHARS,
  playlistError,
} from "../services/courseRules";
import type { Activity } from "./activity";

export type PlaylistSend = (
  params: RequestUrlParam,
) => Promise<{ status: number; text: string }>;

export const DEFAULT_PLAYLIST_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_PLAYLIST_TOTAL_TIMEOUT_MS = 60_000;
export const DEFAULT_PLAYLIST_STALL_RECOVERY_MS = 30_000;
export const DEFAULT_PLAYLIST_MAX_IN_FLIGHT = 2;

export interface PlaylistTransportOptions {
  requestTimeoutMs?: number;
  totalTimeoutMs?: number;
  stallRecoveryMs?: number;
  maxInFlight?: number;
  now?: () => number;
}

interface InFlightSlot {
  startedAt: number;
  abandonedAt?: number;
  maxLifetimeMs: number;
  stallRecoveryMs: number;
}

const activeSlots = new Set<InFlightSlot>();

function pruneStalledSlots(currentNow: number): void {
  for (const slot of activeSlots) {
    if (
      slot.abandonedAt !== undefined &&
      currentNow - slot.abandonedAt >= slot.stallRecoveryMs
    ) {
      activeSlots.delete(slot);
      continue;
    }
    if (currentNow - slot.startedAt >= slot.maxLifetimeMs) {
      activeSlots.delete(slot);
    }
  }
}

export function getActivePlaylistRequestCount(currentNow = Date.now()): number {
  pruneStalledSlots(currentNow);
  return activeSlots.size;
}

export function resetPlaylistTransportState(): void {
  activeSlots.clear();
}

/**
 * Wraps Obsidian's `requestUrl` (which has no native `AbortSignal` support) with:
 * - Strict canonical GET / `youtubei/v1/browse` POST allowlisting
 * - Per-request and total import deadlines
 * - Immediate caller unblocking on `AbortSignal` cancellation
 * - Bounded request slots with automatic stall/abandonment recovery
 */
export function playlistTransport(
  signal: AbortSignal,
  activity: Activity,
  send: PlaylistSend = requestUrl,
  options: PlaylistTransportOptions = {},
): (url: string, body?: string) => Promise<string> {
  const now = options.now ?? (() => Date.now());
  const requestTimeoutMs = Math.max(
    1,
    options.requestTimeoutMs ?? DEFAULT_PLAYLIST_REQUEST_TIMEOUT_MS,
  );
  const totalTimeoutMs = Math.max(
    1,
    options.totalTimeoutMs ?? DEFAULT_PLAYLIST_TOTAL_TIMEOUT_MS,
  );
  const stallRecoveryMs = Math.max(
    1,
    options.stallRecoveryMs ?? DEFAULT_PLAYLIST_STALL_RECOVERY_MS,
  );
  const maxInFlight = Math.max(
    1,
    Math.floor(options.maxInFlight ?? DEFAULT_PLAYLIST_MAX_IN_FLIGHT),
  );

  const sessionStart = now();
  const totalDeadline = sessionStart + totalTimeoutMs;

  return async (url: string, body?: string): Promise<string> => {
    if (signal.aborted) {
      throw playlistError("cancelled");
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw playlistError("invalid_url", "Unexpected playlist request.");
    }

    const id = parsedUrl.searchParams.get("list");
    const isGet = body === undefined;
    if (
      isGet
        ? !id ||
          !isPlaylist(id) ||
          url !== `https://www.youtube.com/playlist?list=${id}`
        : url !== "https://www.youtube.com/youtubei/v1/browse" ||
          !body ||
          body.length > MAX_PLAYLIST_POST_BODY_CHARS
    ) {
      throw playlistError("invalid_url", "Unexpected playlist request.");
    }

    const currentNow = now();
    const remainingTotalMs = totalDeadline - currentNow;
    if (remainingTotalMs <= 0) {
      throw playlistError("transport_timeout");
    }

    pruneStalledSlots(currentNow);
    if (activeSlots.size >= maxInFlight) {
      throw playlistError("transport_busy");
    }

    const effectiveTimeoutMs = Math.max(
      1,
      Math.min(requestTimeoutMs, remainingTotalMs),
    );
    const slot: InFlightSlot = {
      startedAt: currentNow,
      maxLifetimeMs: Math.max(totalTimeoutMs, requestTimeoutMs) + stallRecoveryMs,
      stallRecoveryMs,
    };
    activeSlots.add(slot);
    const deadline = currentNow + effectiveTimeoutMs;

    const sendPromise = Promise.resolve().then(() => {
      if (signal.aborted) throw playlistError("cancelled");
      if (now() >= deadline) throw playlistError("transport_timeout");
      activity.record("playlist");
      return send({
        url,
        method: isGet ? "GET" : "POST",
        throw: false,
        headers: { "Accept-Language": "en-US,en;q=0.9" },
        ...(isGet ? {} : { contentType: "application/json", body }),
      });
    }).finally(() => {
      activeSlots.delete(slot);
    });

    // Prevent unhandled rejection if an abandoned or timed-out request fails later.
    sendPromise.catch(() => {});

    let timerId: number | undefined;
    let onAbort: (() => void) | undefined;

    const raceOutcome = new Promise<never>((_resolve, reject) => {
      onAbort = () => {
        slot.abandonedAt ??= now();
        reject(playlistError("cancelled"));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });

      timerId = window.setTimeout(() => {
        slot.abandonedAt ??= now();
        reject(playlistError("transport_timeout"));
      }, effectiveTimeoutMs);
    });

    try {
      const result = await Promise.race([sendPromise, raceOutcome]);
      if (signal.aborted) {
        throw playlistError("cancelled");
      }
      if (now() >= deadline) throw playlistError("transport_timeout");
      if (
        result.status !== 200 ||
        typeof result.text !== "string" ||
        !result.text ||
        result.text.length > MAX_PLAYLIST_RESPONSE_CHARS
      ) {
        throw playlistError("transport_failed");
      }
      return result.text;
    } finally {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
      if (onAbort) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  };
}
