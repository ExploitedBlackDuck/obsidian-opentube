import {
  buildChannelUrl,
  isPlaylist,
  parseChannelInput,
} from "../security/urlValidator";
import {
  MAX_COURSE_ENTRIES,
  playlistError,
  PlaylistImportError,
  PlaylistImportErrorCode,
} from "../services/courseRules";
import { Course, validateCourse } from "../services/courses";
import {
  checkPlaylistAlerts,
  extractDeclaredVideoCount,
  extractPlaylistTitle,
  extractWebClientVersion,
  extractYtInitialData,
  getArray,
  locateSelectedPlaylistList,
  verifyPagePlaylistIdentity,
} from "./playlistHtml";
import {
  consumePageItems,
  extractBrowseContinuationPage,
  extractLegacyRendererContinuation,
} from "./playlistItems";

export { PlaylistImportError, type PlaylistImportErrorCode };

const BROWSE_CONTINUATION_URL = "https://www.youtube.com/youtubei/v1/browse";

/**
 * Directly imports a full public YouTube playlist by URL without an API key,
 * cookies, credentials, or external helpers.
 *
 * Security and completeness guarantees:
 * - Validates and canonicalizes input to `https://www.youtube.com/playlist?list=<PL…>`.
 * - Fails early when the declared total count is missing or outside `1..5000`.
 * - Enforces bounded forward progress (`+>=1` lesson per page up to `declaredTotal`)
 *   with unique continuation tokens and page-supplied public `WEB` clientVersion.
 * - Fails closed on alerts, hidden unavailable items, mismatched targets/IDs,
 *   absolute index regressions, loops, or aborts.
 */
export async function fetchPublicPlaylist(
  input: string,
  signal: AbortSignal,
  request: (url: string, body?: string) => Promise<string>,
): Promise<Course> {
  const parsed = parseChannelInput(input);
  if (parsed.kind !== "channel_id" || !isPlaylist(parsed.channelId)) {
    throw playlistError("invalid_url");
  }
  const playlistId = parsed.channelId;

  if (signal.aborted) {
    throw playlistError("cancelled");
  }

  const playlistUrl = buildChannelUrl(playlistId);
  const html = await request(playlistUrl);
  if (signal.aborted) {
    throw playlistError("cancelled");
  }

  const initialData = extractYtInitialData(html);
  checkPlaylistAlerts(initialData);

  const declaredTotal = extractDeclaredVideoCount(initialData);
  if (declaredTotal === undefined) {
    throw playlistError("missing_count");
  }
  if (declaredTotal < 1 || declaredTotal > MAX_COURSE_ENTRIES) {
    throw playlistError("invalid_count");
  }

  const { selectedTab, listRenderer } = locateSelectedPlaylistList(initialData, playlistId);
  verifyPagePlaylistIdentity(initialData, selectedTab, listRenderer, playlistId);

  const initialItems = getArray(listRenderer, "contents");
  if (!initialItems) {
    throw playlistError("missing_list", "Playlist video list has no contents.");
  }

  let expectedTargetId =
    typeof listRenderer.targetId === "string" && listRenderer.targetId.trim()
      ? listRenderer.targetId
      : undefined;

  const clientVersion = extractWebClientVersion(html, initialData);
  const title = extractPlaylistTitle(initialData, playlistId);
  const entries: { id: string | null; title: string }[] = [];
  const seenTokens = new Set<string>();

  let nextToken = consumePageItems(
    initialItems,
    playlistId,
    entries,
    extractLegacyRendererContinuation(listRenderer),
  );

  while (nextToken) {
    if (signal.aborted) {
      throw playlistError("cancelled");
    }
    if (seenTokens.has(nextToken)) {
      throw playlistError("continuation_loop");
    }
    if (entries.length >= declaredTotal) {
      throw playlistError(
        "count_mismatch",
        "Playlist continuation exceeded declared playlist count.",
      );
    }
    if (!clientVersion) {
      throw playlistError("missing_client_version");
    }
    seenTokens.add(nextToken);

    const requestBody = JSON.stringify({
      context: {
        client: {
          clientName: "WEB",
          clientVersion,
        },
      },
      continuation: nextToken,
    });

    const pageJson = await request(BROWSE_CONTINUATION_URL, requestBody);
    if (signal.aborted) {
      throw playlistError("cancelled");
    }

    const contPage = extractBrowseContinuationPage(pageJson, playlistId, expectedTargetId);
    if (contPage.targetId && !expectedTargetId) {
      expectedTargetId = contPage.targetId;
    }

    const beforeCount = entries.length;
    nextToken = consumePageItems(
      contPage.items,
      playlistId,
      entries,
      contPage.legacyContinuation,
    );
    if (entries.length <= beforeCount || entries.length > declaredTotal) {
      throw playlistError("count_mismatch");
    }
  }

  if (entries.length !== declaredTotal) {
    throw playlistError("count_mismatch");
  }

  return validateCourse({
    id: playlistId,
    title,
    entries,
    playlist_count: declaredTotal,
  });
}
