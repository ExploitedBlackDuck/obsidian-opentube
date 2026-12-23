import { sanitizeText } from "../security/sanitizer";
import { isPlaylist, isValidVideoId } from "../security/urlValidator";

export const MAX_COURSE_JSON_LENGTH = 8_000_000;
export const MAX_COURSE_ENTRIES = 5000;

export interface CourseEntry {
  id: string | null;
  title: string;
}

export interface Course {
  id: string;
  title: string;
  entries: { id: string | null; title: string }[];
}

export interface CourseProgress {
  done: number;
  total: number;
  next: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const UNAVAILABLE_TITLE_REGEX = /^\[?(?:private|deleted|unavailable) video\]?$/i;

/**
 * Parses and validates a yt-dlp flat playlist JSON export (`yt-dlp --flat-playlist -J`)
 * into an ordered Course while preserving unavailable lesson slots (`id: null`) and
 * intentional repeats.
 */
export function parseCourse(raw: string): Course {
  if (typeof raw !== "string" || raw.length > MAX_COURSE_JSON_LENGTH) {
    throw new Error("Playlist JSON exceeds the 8 MB limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Invalid playlist JSON.");
  }

  if (!isRecord(parsed)) {
    throw new Error("Expected a playlist JSON object.");
  }

  if (parsed._type !== undefined && parsed._type !== null && parsed._type !== "playlist") {
    throw new Error("Expected a yt-dlp playlist export.");
  }

  if (typeof parsed.id !== "string" || parsed.id !== parsed.id.trim() || !isPlaylist(parsed.id)) {
    throw new Error("Playlist JSON must include a standard public YouTube playlist ID (PL…).");
  }
  const id = parsed.id;

  if (parsed.title !== undefined && parsed.title !== null && typeof parsed.title !== "string") {
    throw new Error("Invalid playlist title.");
  }
  const cleanCourseTitle =
    typeof parsed.title === "string" ? sanitizeText(parsed.title, 160) : "";
  const title = cleanCourseTitle || id;

  if (!Array.isArray(parsed.entries)) {
    throw new Error("Playlist JSON must include an entries array.");
  }
  const rawEntries: unknown[] = parsed.entries;
  if (rawEntries.length < 1 || rawEntries.length > MAX_COURSE_ENTRIES) {
    throw new Error(`Playlist must contain between 1 and ${MAX_COURSE_ENTRIES} entries.`);
  }

  if (parsed.playlist_count !== undefined && parsed.playlist_count !== null) {
    if (
      typeof parsed.playlist_count !== "number" ||
      !Number.isSafeInteger(parsed.playlist_count) ||
      parsed.playlist_count !== rawEntries.length
    ) {
      throw new Error("Playlist is incomplete: entry count does not match playlist_count.");
    }
  }

  const entries: { id: string | null; title: string }[] = [];

  for (const item of rawEntries) {
    if (item === null) {
      entries.push({ id: null, title: "Unavailable lesson" });
      continue;
    }

    if (!isRecord(item)) {
      throw new Error("Invalid playlist entry.");
    }

    if (
      item.playlist_id !== undefined &&
      item.playlist_id !== null &&
      item.playlist_id !== id
    ) {
      throw new Error("Playlist entry belongs to a different playlist.");
    }

    if (item.title !== undefined && item.title !== null && typeof item.title !== "string") {
      throw new Error("Invalid lesson title.");
    }
    const cleanTitle =
      typeof item.title === "string" ? sanitizeText(item.title, 240) : "";

    if (
      item.availability !== undefined &&
      item.availability !== null &&
      typeof item.availability !== "string"
    ) {
      throw new Error("Invalid lesson availability.");
    }
    const availability =
      typeof item.availability === "string" ? item.availability.trim().toLowerCase() : "";
    const unavailableByStatus =
      availability !== "" && availability !== "public" && availability !== "unlisted";
    const unavailableByTitle = UNAVAILABLE_TITLE_REGEX.test(cleanTitle);

    if (item.id === null || item.id === undefined) {
      entries.push({
        id: null,
        title: cleanTitle || "Unavailable lesson",
      });
      continue;
    }

    if (typeof item.id !== "string") {
      throw new Error("Invalid video ID in playlist entry.");
    }

    if (item.id === "" && (unavailableByStatus || unavailableByTitle)) {
      entries.push({
        id: null,
        title: cleanTitle || "Unavailable lesson",
      });
      continue;
    }

    if (item.id !== item.id.trim() || !isValidVideoId(item.id) || item.id in Object.prototype) {
      throw new Error("Invalid video ID in playlist entry.");
    }

    if (unavailableByStatus || unavailableByTitle) {
      entries.push({
        id: null,
        title: cleanTitle || "Unavailable lesson",
      });
    } else {
      entries.push({
        id: item.id,
        title: cleanTitle || item.id,
      });
    }
  }

  return { id, title, entries };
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
