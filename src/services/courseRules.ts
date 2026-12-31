import { sanitizeText } from "../security/sanitizer";
import { isValidVideoId } from "../security/urlValidator";

export const MAX_COURSE_ENTRIES = 5000;
export const MAX_COURSE_JSON_LENGTH = 8_000_000;
export const MAX_PLAYLIST_RESPONSE_CHARS = 16_000_000;
export const MAX_PLAYLIST_POST_BODY_CHARS = 65_536;
export const MAX_CONTINUATION_TOKEN_LENGTH = 4096;
export const MAX_COURSE_TITLE_LENGTH = 160;
export const MAX_LESSON_TITLE_LENGTH = 240;
export const DEFAULT_UNAVAILABLE_LESSON_TITLE = "Unavailable lesson";

export const UNAVAILABLE_LESSON_TITLE_REGEX =
  /^\[?(?:private|deleted|unavailable) video\]?$/i;

export type PlaylistImportErrorCode =
  | "cancelled"
  | "invalid_url"
  | "invalid_response"
  | "missing_initial_data"
  | "truncated_initial_data"
  | "malformed_initial_data"
  | "duplicate_initial_data"
  | "alert_error"
  | "hidden_unavailable"
  | "missing_count"
  | "invalid_count"
  | "count_mismatch"
  | "identity_mismatch"
  | "missing_list"
  | "ambiguous_list"
  | "missing_client_version"
  | "invalid_continuation"
  | "continuation_loop"
  | "target_mismatch"
  | "foreign_entry"
  | "malformed_entry"
  | "invalid_video_id"
  | "index_mismatch"
  | "limit_exceeded"
  | "transport_busy"
  | "transport_timeout"
  | "transport_failed";

const DEFAULT_ERROR_MESSAGES: Record<PlaylistImportErrorCode, string> = {
  cancelled: "Import cancelled.",
  invalid_url: "Enter a public YouTube playlist URL.",
  invalid_response: "Invalid or oversized playlist page response.",
  missing_initial_data: "Unable to locate ytInitialData on playlist page.",
  truncated_initial_data: "Truncated ytInitialData JSON on playlist page.",
  malformed_initial_data: "Malformed ytInitialData JSON on playlist page.",
  duplicate_initial_data: "Ambiguous duplicate ytInitialData blocks on playlist page.",
  alert_error: "Playlist page reported an error.",
  hidden_unavailable: "Playlist omits hidden unavailable videos; result is incomplete.",
  missing_count: "Couldn't verify the full lesson count. Try a local export.",
  invalid_count: `Playlist must contain between 1 and ${MAX_COURSE_ENTRIES} entries.`,
  count_mismatch: "Playlist response is incomplete: entry count does not match declared total.",
  identity_mismatch: "Playlist page does not match the requested playlist ID.",
  missing_list: "Expected exactly one playlist video list in the selected tab.",
  ambiguous_list: "Ambiguous multiple playlist video lists in the selected tab.",
  missing_client_version: "Unable to determine public YouTube WEB client version for pagination.",
  invalid_continuation: "Invalid or unrecognized playlist continuation response.",
  continuation_loop: "Playlist continuation loop detected.",
  target_mismatch: "Continuation response targetId does not match the selected playlist.",
  foreign_entry: "Playlist entry belongs to a foreign playlist.",
  malformed_entry: "Malformed playlist lesson entry.",
  invalid_video_id: "Invalid YouTube video ID in playlist entry.",
  index_mismatch: "Playlist items are out of order or missing.",
  limit_exceeded: `Playlist exceeds the ${MAX_COURSE_ENTRIES}-lesson limit.`,
  transport_busy: "A playlist request is still finishing. Try again shortly.",
  transport_timeout: "Playlist request timed out. Try again or use a local export.",
  transport_failed: "Couldn't retrieve a complete public playlist. Try again or use a local export.",
};

export class PlaylistImportError extends Error {
  readonly code: PlaylistImportErrorCode;

  constructor(code: PlaylistImportErrorCode, message?: string) {
    super(message ?? DEFAULT_ERROR_MESSAGES[code]);
    this.name = "PlaylistImportError";
    this.code = code;
  }
}

export function playlistError(
  code: PlaylistImportErrorCode,
  message?: string,
): PlaylistImportError {
  return new PlaylistImportError(code, message);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isValidSafeVideoId(value: string): boolean {
  return (
    value === value.trim() &&
    isValidVideoId(value) &&
    !(value in Object.prototype)
  );
}

export function isUnavailableLessonTitle(title: string): boolean {
  return UNAVAILABLE_LESSON_TITLE_REGEX.test(title.trim());
}

export type AvailabilityClassification = "playable" | "unavailable" | "unknown";

export function classifyAvailabilityStatus(
  status: string | null | undefined,
): AvailabilityClassification {
  if (status === undefined || status === null) return "unknown";
  const normalized = status.trim().toLowerCase();
  if (!normalized) return "unknown";
  if (normalized === "public" || normalized === "unlisted") {
    return "playable";
  }
  return "unavailable";
}

export interface LessonSlotInput {
  rawId: unknown;
  rawTitle: string;
  explicitPlayable?: boolean;
  status?: string | null;
  hasVerifiedWatchEvidence?: boolean;
  allowExplicitNullId?: boolean;
}

/**
 * Centralizes lesson availability and ID validation across public playlist pages,
 * YouTube Data API imports, and yt-dlp flat playlist JSON exports:
 * - Explicit playable / public / unlisted status or verified watch evidence
 *   outranks unavailable-looking titles (`"Deleted video"`, `"[Private video]"`).
 * - Playable or unmarked rows missing a valid video ID are rejected as malformed.
 * - Genuine unavailable slots preserve order as `{ id: null, title }`.
 */
export function resolveLessonSlot(input: LessonSlotInput): {
  id: string | null;
  title: string;
} {
  const cleanTitle = sanitizeText(input.rawTitle, MAX_LESSON_TITLE_LENGTH);

  if (
    input.rawId !== undefined &&
    input.rawId !== null &&
    typeof input.rawId !== "string"
  ) {
    throw playlistError("invalid_video_id");
  }

  let validId: string | null = null;
  if (typeof input.rawId === "string" && input.rawId !== "") {
    if (!isValidSafeVideoId(input.rawId)) {
      throw playlistError("invalid_video_id");
    }
    validId = input.rawId;
  }

  const statusClass = classifyAvailabilityStatus(input.status);
  if (
    (input.explicitPlayable === true && statusClass === "unavailable") ||
    (input.explicitPlayable === false && statusClass === "playable")
  ) {
    throw playlistError(
      "malformed_entry",
      "Conflicting availability markers on playlist entry.",
    );
  }

  if (input.explicitPlayable === false || statusClass === "unavailable") {
    return {
      id: null,
      title: cleanTitle || DEFAULT_UNAVAILABLE_LESSON_TITLE,
    };
  }

  if (
    input.explicitPlayable === true ||
    statusClass === "playable" ||
    input.hasVerifiedWatchEvidence === true
  ) {
    if (!validId) {
      throw playlistError(
        "malformed_entry",
        "Playable playlist entry is missing a valid video ID.",
      );
    }
    return {
      id: validId,
      title: cleanTitle || validId,
    };
  }

  if (!validId) {
    if (input.rawId === null && input.allowExplicitNullId) {
      return {
        id: null,
        title: cleanTitle || DEFAULT_UNAVAILABLE_LESSON_TITLE,
      };
    }
    if (isUnavailableLessonTitle(cleanTitle)) {
      return {
        id: null,
        title: cleanTitle || DEFAULT_UNAVAILABLE_LESSON_TITLE,
      };
    }
    throw playlistError(
      "malformed_entry",
      "Malformed playlist entry is missing a video ID.",
    );
  }

  if (isUnavailableLessonTitle(cleanTitle)) {
    return {
      id: null,
      title: cleanTitle || DEFAULT_UNAVAILABLE_LESSON_TITLE,
    };
  }

  return {
    id: validId,
    title: cleanTitle || validId,
  };
}
