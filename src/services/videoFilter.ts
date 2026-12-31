import { sanitizeText } from "../security/sanitizer";
import type { Channel, OpenTubeData, VideoItem } from "../types/models";

export const MAX_FILTER_TERMS = 100;
export const MAX_FILTER_TERM_LENGTH = 120;

export type VideoFilterOverride = "keep" | "hide";

export type VideoVisibilityReason =
  | "visible"
  | "manual_keep"
  | "manual_hide"
  | "protected"
  | "excluded"
  | "not_included";

export interface VideoVisibilityResult {
  hidden: boolean;
  reason: VideoVisibilityReason;
}

export interface ChannelFilterPreview {
  total: number;
  visible: number;
  hidden: number;
  protectedKept: number;
  manualKept: number;
  manualHidden: number;
  hiddenVideos: VideoItem[];
  visibleVideos: VideoItem[];
}

export function parseFilterTerms(raw: unknown): string[] {
  const pieces: string[] = [];
  if (typeof raw === "string") {
    pieces.push(...raw.split(/[\r\n,]+/));
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        pieces.push(...item.split(/[\r\n,]+/));
      }
    }
  } else {
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const piece of pieces) {
    const clean = sanitizeText(piece, MAX_FILTER_TERM_LENGTH).trim();
    if (!clean) continue;
    const key = clean.normalize("NFKC").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_FILTER_TERMS) break;
  }
  return out;
}

export function formatFilterTerms(terms: readonly string[] | undefined): string {
  return (terms ?? []).join(", ");
}

export function filterTermsEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const left = parseFilterTerms(a);
  const right = parseFilterTerms(b);
  return left.length === right.length && left.every((term, idx) => term === right[idx]);
}

export function courseVideoIdsFromData(data: OpenTubeData): Set<string> {
  const ids = new Set<string>();
  for (const course of Object.values(data.courses ?? {})) {
    for (const entry of course.entries) {
      if (entry.id) ids.add(entry.id);
    }
  }
  return ids;
}

/**
 * Videos with notes, watch history (watching/watched), saved flags (Watch Later / OpenMarks),
 * or course enrollments are protected from automatic per-channel title hiding.
 */
export function isProtectedVideoState(
  video: VideoItem,
  courseVideoIds?: ReadonlySet<string | null>,
): boolean {
  return Boolean(
    video.notePath ||
      video.watchLater ||
      video.savedToOpenMarks ||
      video.openMarksRef ||
      video.watchStatus === "watched" ||
      video.watchStatus === "watching" ||
      courseVideoIds?.has(video.id),
  );
}

export function matchesTitleRules(
  title: string,
  includeTerms?: readonly string[],
  excludeTerms?: readonly string[],
): "visible" | "excluded" | "not_included" {
  const includes = (includeTerms ?? [])
    .map((t) => t.normalize("NFKC").toLowerCase().trim())
    .filter(Boolean);
  const excludes = (excludeTerms ?? [])
    .map((t) => t.normalize("NFKC").toLowerCase().trim())
    .filter(Boolean);

  if (includes.length === 0 && excludes.length === 0) {
    return "visible";
  }

  const foldedTitle = title.normalize("NFKC").toLowerCase();
  // Exclusions always win over includes
  if (excludes.some((term) => foldedTitle.includes(term))) {
    return "excluded";
  }
  if (includes.length > 0 && !includes.some((term) => foldedTitle.includes(term))) {
    return "not_included";
  }
  return "visible";
}

type RuleSource = Pick<Channel, "id" | "includeTerms" | "excludeTerms">;

export function evaluateVideoVisibility(
  video: VideoItem,
  data: OpenTubeData,
  courseVideoIds?: ReadonlySet<string | null>,
  channelDraft?: RuleSource,
): VideoVisibilityResult {
  if (video.filterOverride === "keep") {
    return { hidden: false, reason: "manual_keep" };
  }
  if (video.filterOverride === "hide") {
    return { hidden: true, reason: "manual_hide" };
  }

  const resolveSource = (id: string): RuleSource | undefined =>
    channelDraft?.id === id ? channelDraft : data.channels[id];

  let ruleOutcome: "visible" | "excluded" | "not_included" = "visible";

  const primary = resolveSource(video.channelId);
  if (primary) {
    ruleOutcome = matchesTitleRules(
      video.title,
      primary.includeTerms,
      primary.excludeTerms,
    );
  } else if (video.playlistIds?.length) {
    const playlistSources = video.playlistIds
      .map((pid) => resolveSource(pid))
      .filter((src): src is RuleSource => Boolean(src));
    if (playlistSources.length > 0) {
      const outcomes = playlistSources.map((src) =>
        matchesTitleRules(video.title, src.includeTerms, src.excludeTerms),
      );
      if (outcomes.every((o) => o !== "visible")) {
        ruleOutcome = outcomes.includes("excluded") ? "excluded" : "not_included";
      }
    }
  }

  if (ruleOutcome !== "visible") {
    if (isProtectedVideoState(video, courseVideoIds)) {
      return { hidden: false, reason: "protected" };
    }
    return { hidden: true, reason: ruleOutcome };
  }

  return { hidden: false, reason: "visible" };
}

export function isVideoHidden(
  video: VideoItem,
  data: OpenTubeData,
  courseVideoIds?: ReadonlySet<string | null>,
): boolean {
  return evaluateVideoVisibility(video, data, courseVideoIds).hidden;
}

export function previewChannelFilter(
  data: OpenTubeData,
  channelId: string,
  draft: { includeTerms?: readonly string[]; excludeTerms?: readonly string[] },
): ChannelFilterPreview {
  const courseIds = courseVideoIdsFromData(data);
  const normalizedDraft: RuleSource = {
    id: channelId,
    includeTerms: parseFilterTerms(draft.includeTerms),
    excludeTerms: parseFilterTerms(draft.excludeTerms),
  };

  const channelVideos = Object.values(data.videos)
    .filter((v) => v.channelId === channelId || v.playlistIds?.includes(channelId))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  const hiddenVideos: VideoItem[] = [];
  const visibleVideos: VideoItem[] = [];
  let protectedKept = 0;
  let manualKept = 0;
  let manualHidden = 0;

  for (const video of channelVideos) {
    const res = evaluateVideoVisibility(video, data, courseIds, normalizedDraft);
    if (res.reason === "protected") protectedKept += 1;
    if (res.reason === "manual_keep") manualKept += 1;
    if (res.reason === "manual_hide") manualHidden += 1;

    if (res.hidden) {
      hiddenVideos.push(video);
    } else {
      visibleVideos.push(video);
    }
  }

  return {
    total: channelVideos.length,
    visible: visibleVideos.length,
    hidden: hiddenVideos.length,
    protectedKept,
    manualKept,
    manualHidden,
    hiddenVideos,
    visibleVideos,
  };
}
