import { sanitizeText } from "../security/sanitizer";
import { isPlaylist } from "../security/urlValidator";
import {
  DEFAULT_UNAVAILABLE_LESSON_TITLE,
  isRecord,
  isValidSafeVideoId,
  MAX_COURSE_ENTRIES,
  MAX_COURSE_JSON_LENGTH,
  MAX_COURSE_TITLE_LENGTH,
  MAX_LESSON_TITLE_LENGTH,
  playlistError,
  resolveLessonSlot,
} from "./courseRules";

export { MAX_COURSE_ENTRIES, MAX_COURSE_JSON_LENGTH };

export interface CourseEntry {
  id: string | null;
  title: string;
}

export interface Course {
  // Only local previews carry this field. Null means the file omitted its count.
  // validateCourse strips this transient metadata before persistence.
  playlist_count?: number | null;
  id: string;
  title: string;
  entries: { id: string | null; title: string }[];
}

export interface CourseProgress {
  done: number;
  total: number;
  next: string | null;
}

export function requireReplacementCount(course: Course): void {
  if (course.playlist_count === null) {
    throw playlistError(
      "missing_count",
      "Replacing an existing course from local JSON requires a matching integer playlist_count.",
    );
  }
}

function validateEntryPlaylistIndex(
  rawIndex: unknown,
  expectedPosition: number,
): void {
  if (rawIndex === undefined || rawIndex === null) return;
  if (
    typeof rawIndex !== "number" ||
    !Number.isSafeInteger(rawIndex) ||
    rawIndex !== expectedPosition + 1
  ) {
    throw playlistError(
      "index_mismatch",
      "Playlist entry playlist_index is invalid or out of order.",
    );
  }
}

function parseCourseHeader(parsed: Record<string, unknown>): {
  id: string;
  title: string;
  rawEntries: unknown[];
  hasVerifiedCount: boolean;
} {
  if (parsed._type !== undefined && parsed._type !== null && parsed._type !== "playlist") {
    throw playlistError("malformed_entry", "Expected a yt-dlp playlist export.");
  }

  if (
    typeof parsed.id !== "string" ||
    parsed.id !== parsed.id.trim() ||
    !isPlaylist(parsed.id)
  ) {
    throw playlistError(
      "invalid_url",
      "Playlist JSON must include a standard public YouTube playlist ID (PL…).",
    );
  }
  const id = parsed.id;

  if (
    parsed.title !== undefined &&
    parsed.title !== null &&
    typeof parsed.title !== "string"
  ) {
    throw playlistError("malformed_entry", "Invalid playlist title.");
  }
  const cleanCourseTitle =
    typeof parsed.title === "string"
      ? sanitizeText(parsed.title, MAX_COURSE_TITLE_LENGTH)
      : "";
  const title = cleanCourseTitle || id;

  if (!Array.isArray(parsed.entries)) {
    throw playlistError("malformed_entry", "Playlist JSON must include an entries array.");
  }
  const rawEntries: unknown[] = parsed.entries;
  if (rawEntries.length < 1 || rawEntries.length > MAX_COURSE_ENTRIES) {
    throw playlistError("invalid_count");
  }

  let hasVerifiedCount = false;
  if (parsed.playlist_count !== undefined && parsed.playlist_count !== null) {
    if (
      typeof parsed.playlist_count !== "number" ||
      !Number.isSafeInteger(parsed.playlist_count) ||
      parsed.playlist_count !== rawEntries.length
    ) {
      throw playlistError(
        "count_mismatch",
        "Playlist is incomplete: entry count does not match playlist_count.",
      );
    }
    hasVerifiedCount = true;
  }

  return { id, title, rawEntries, hasVerifiedCount };
}

/**
 * Validates an already-resolved Course structure (during save, reload, or post-fetch)
 * without stripping verified video IDs whose titles happen to resemble unavailable text.
 */
export function validateCourse(input: unknown): Course {
  if (!isRecord(input)) {
    throw playlistError("malformed_entry", "Expected a course object.");
  }

  const { id, title, rawEntries } = parseCourseHeader(input);
  const entries: { id: string | null; title: string }[] = [];

  for (const item of rawEntries) {
    if (!isRecord(item)) {
      throw playlistError("malformed_entry", "Invalid course entry.");
    }
    validateEntryPlaylistIndex(item.playlist_index, entries.length);
    if (
      item.playlist_id !== undefined &&
      item.playlist_id !== null &&
      item.playlist_id !== id
    ) {
      throw playlistError("foreign_entry");
    }
    if (item.title !== undefined && item.title !== null && typeof item.title !== "string") {
      throw playlistError("malformed_entry", "Invalid lesson title.");
    }
    const cleanTitle =
      typeof item.title === "string"
        ? sanitizeText(item.title, MAX_LESSON_TITLE_LENGTH)
        : "";

    if (item.id === null) {
      entries.push({
        id: null,
        title: cleanTitle || DEFAULT_UNAVAILABLE_LESSON_TITLE,
      });
      continue;
    }

    if (typeof item.id !== "string" || !isValidSafeVideoId(item.id)) {
      throw playlistError("invalid_video_id");
    }

    entries.push({
      id: item.id,
      title: cleanTitle || item.id,
    });
  }

  return { id, title, entries };
}

/**
 * Parses and validates a yt-dlp flat playlist JSON export (`yt-dlp --flat-playlist -J`)
 * into an ordered Course while preserving unavailable lesson slots (`id: null`),
 * honoring explicit playable/public/unlisted status over title heuristics, and
 * keeping intentional repeats in order.
 */
export function parseCourse(raw: string): Course {
  if (typeof raw !== "string" || raw.length > MAX_COURSE_JSON_LENGTH) {
    throw playlistError("limit_exceeded", "Playlist JSON exceeds the 8 MB limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw playlistError("malformed_entry", "Invalid playlist JSON.");
  }

  if (!isRecord(parsed)) {
    throw playlistError("malformed_entry", "Expected a playlist JSON object.");
  }

  const { id, title, rawEntries, hasVerifiedCount } = parseCourseHeader(parsed);
  const entries: { id: string | null; title: string }[] = [];

  for (const item of rawEntries) {
    if (item === null) {
      entries.push({ id: null, title: DEFAULT_UNAVAILABLE_LESSON_TITLE });
      continue;
    }

    if (!isRecord(item)) {
      throw playlistError("malformed_entry", "Invalid playlist entry.");
    }

    validateEntryPlaylistIndex(item.playlist_index, entries.length);

    if (
      item.playlist_id !== undefined &&
      item.playlist_id !== null &&
      item.playlist_id !== id
    ) {
      throw playlistError(
        "foreign_entry",
        "Playlist entry belongs to a different playlist.",
      );
    }

    if (item.title !== undefined && item.title !== null && typeof item.title !== "string") {
      throw playlistError("malformed_entry", "Invalid lesson title.");
    }
    const rawTitle = typeof item.title === "string" ? item.title : "";

    if (
      item.availability !== undefined &&
      item.availability !== null &&
      typeof item.availability !== "string"
    ) {
      throw playlistError("malformed_entry", "Invalid lesson availability.");
    }

    let explicitPlayable: boolean | undefined;
    if (item.is_playable !== undefined && item.is_playable !== null) {
      if (typeof item.is_playable !== "boolean") {
        throw playlistError("malformed_entry", "Invalid is_playable flag.");
      }
      explicitPlayable = item.is_playable;
    } else if (item.isPlayable !== undefined && item.isPlayable !== null) {
      if (typeof item.isPlayable !== "boolean") {
        throw playlistError("malformed_entry", "Invalid isPlayable flag.");
      }
      explicitPlayable = item.isPlayable;
    }

    entries.push(
      resolveLessonSlot({
        rawId: item.id,
        rawTitle,
        explicitPlayable,
        status: typeof item.availability === "string" ? item.availability : undefined,
        allowExplicitNullId: true,
      }),
    );
  }

  return { id, title, entries, playlist_count: hasVerifiedCount ? entries.length : null };
}

/**
 * Computes watched progress across playable lessons in a course and locates the
 * first unwatched playable lesson ID for resuming.
 */
export function courseProgress(
  course: Course,
  watched: (id: string) => boolean,
): CourseProgress {
  let done = 0;
  let total = 0;
  let next: string | null = null;

  for (const entry of course.entries) {
    if (!entry.id) continue;
    total += 1;
    if (watched(entry.id)) {
      done += 1;
    } else if (next === null) {
      next = entry.id;
    }
  }

  return { done, total, next };
}
