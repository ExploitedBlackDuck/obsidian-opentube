import {
  isRecord,
  isValidSafeVideoId,
  MAX_CONTINUATION_TOKEN_LENGTH,
  MAX_COURSE_ENTRIES,
  MAX_PLAYLIST_RESPONSE_CHARS,
  playlistError,
  resolveLessonSlot,
} from "../services/courseRules";
import { checkPlaylistAlerts, getArray, getRecord, JsonRecord, readText } from "./playlistHtml";

function validateToken(token: string): string {
  if (
    !token ||
    token !== token.trim() ||
    token.length > MAX_CONTINUATION_TOKEN_LENGTH
  ) {
    throw playlistError("invalid_continuation", "Invalid playlist continuation token.");
  }
  return token;
}

export function extractContinuationTokenFromItem(continuationItem: JsonRecord): string {
  const endpoint = getRecord(continuationItem, "continuationEndpoint");
  if (!endpoint) {
    throw playlistError(
      "invalid_continuation",
      "Continuation item is missing continuationEndpoint.",
    );
  }

  const directCmd = getRecord(endpoint, "continuationCommand");
  if (directCmd && typeof directCmd.token === "string") {
    return validateToken(directCmd.token);
  }

  const executor = getRecord(endpoint, "commandExecutorCommand");
  const commands = getArray(executor, "commands") ?? [];
  const tokens: string[] = [];
  for (const cmd of commands) {
    const cont = getRecord(cmd, "continuationCommand");
    if (cont && typeof cont.token === "string") {
      tokens.push(validateToken(cont.token));
    }
  }
  if (tokens.length === 1) {
    return tokens[0];
  }

  throw playlistError(
    "invalid_continuation",
    "Continuation item does not contain a valid continuation token.",
  );
}

export function extractLegacyRendererContinuation(
  renderer: JsonRecord,
): string | undefined {
  const continuations = getArray(renderer, "continuations");
  if (!continuations || continuations.length === 0) return undefined;
  if (continuations.length !== 1) {
    throw playlistError(
      "invalid_continuation",
      "Ambiguous multiple continuations on playlist renderer.",
    );
  }
  const nextData = getRecord(continuations[0], "nextContinuationData");
  if (!nextData || typeof nextData.continuation !== "string") {
    throw playlistError(
      "invalid_continuation",
      "Malformed nextContinuationData on playlist renderer.",
    );
  }
  return validateToken(nextData.continuation);
}

function validateDisplayIndex(rawIndex: unknown, expectedPosition: number): void {
  if (rawIndex === undefined || rawIndex === null) return;

  let rawText: string;
  if (typeof rawIndex === "string") {
    rawText = rawIndex;
  } else if (isRecord(rawIndex)) {
    if ("simpleText" in rawIndex) {
      if (typeof rawIndex.simpleText !== "string") {
        throw playlistError("index_mismatch", "Malformed playlist item display index.");
      }
      rawText = rawIndex.simpleText;
    } else if ("content" in rawIndex) {
      if (typeof rawIndex.content !== "string") {
        throw playlistError("index_mismatch", "Malformed playlist item display index.");
      }
      rawText = rawIndex.content;
    } else if ("runs" in rawIndex) {
      if (!Array.isArray(rawIndex.runs) || rawIndex.runs.length === 0) {
        throw playlistError("index_mismatch", "Malformed playlist item display index.");
      }
      let joined = "";
      for (const run of rawIndex.runs) {
        if (!isRecord(run) || typeof run.text !== "string") {
          throw playlistError("index_mismatch", "Malformed playlist item display index.");
        }
        joined += run.text;
      }
      rawText = joined;
    } else {
      throw playlistError("index_mismatch", "Malformed playlist item display index.");
    }
  } else {
    throw playlistError("index_mismatch", "Malformed playlist item display index.");
  }

  const idxText = rawText.trim();
  if (!/^\d+$/.test(idxText)) {
    throw playlistError("index_mismatch", "Invalid playlist item index.");
  }
  const displayIdx = Number(idxText);
  if (!Number.isSafeInteger(displayIdx) || displayIdx !== expectedPosition + 1) {
    throw playlistError("index_mismatch", "Playlist items are out of order or missing.");
  }
}

function parseLessonRenderer(
  renderer: JsonRecord,
  expectedPlaylistId: string,
  expectedPosition: number,
): { id: string | null; title: string } {
  const hasKnownShape =
    "videoId" in renderer ||
    "title" in renderer ||
    "isPlayable" in renderer ||
    "index" in renderer;
  if (!hasKnownShape) {
    throw playlistError("malformed_entry", "Malformed playlistVideoRenderer entry.");
  }

  if (
    renderer.isPlayable !== undefined &&
    renderer.isPlayable !== null &&
    typeof renderer.isPlayable !== "boolean"
  ) {
    throw playlistError("malformed_entry", "Invalid isPlayable flag on playlist entry.");
  }

  // Require exact 1-based absolute slot position whenever display index is present,
  // rejecting malformed types or unknown objects while preserving genuinely absent indexes.
  validateDisplayIndex(renderer.index, expectedPosition);

  const rawId = renderer.videoId;
  if (rawId !== undefined && rawId !== null && typeof rawId !== "string") {
    throw playlistError("invalid_video_id");
  }
  if (typeof rawId === "string" && rawId !== "" && !isValidSafeVideoId(rawId)) {
    throw playlistError("invalid_video_id");
  }

  const watchEndpoint = getRecord(
    getRecord(renderer, "navigationEndpoint"),
    "watchEndpoint",
  );
  let hasVerifiedWatchEvidence = false;

  if (watchEndpoint) {
    if (
      watchEndpoint.playlistId !== undefined &&
      watchEndpoint.playlistId !== expectedPlaylistId
    ) {
      throw playlistError("foreign_entry");
    }
    if (watchEndpoint.index !== undefined && watchEndpoint.index !== null) {
      if (
        typeof watchEndpoint.index !== "number" ||
        !Number.isSafeInteger(watchEndpoint.index) ||
        watchEndpoint.index !== expectedPosition
      ) {
        throw playlistError(
          "index_mismatch",
          "Playlist watchEndpoint index is out of order.",
        );
      }
    }
    if (watchEndpoint.videoId !== undefined) {
      if (typeof watchEndpoint.videoId !== "string" || !isValidSafeVideoId(watchEndpoint.videoId)) {
        throw playlistError("invalid_video_id");
      }
      if (typeof rawId === "string" && rawId !== "" && watchEndpoint.videoId !== rawId) {
        throw playlistError(
          "malformed_entry",
          "Mismatched videoId in playlist entry watchEndpoint.",
        );
      }
      if (
        typeof rawId === "string" &&
        rawId === watchEndpoint.videoId &&
        renderer.isPlayable !== false
      ) {
        hasVerifiedWatchEvidence = true;
      }
    }
  }

  const rawTitle = readText(renderer.title);
  return resolveLessonSlot({
    rawId,
    rawTitle,
    explicitPlayable:
      typeof renderer.isPlayable === "boolean" ? renderer.isPlayable : undefined,
    hasVerifiedWatchEvidence,
    allowExplicitNullId: false,
  });
}

function parseLockupRenderer(
  lockup: JsonRecord,
  expectedPlaylistId: string,
  expectedPosition: number,
): { id: string | null; title: string } {
  if (lockup.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") {
    throw playlistError(
      "malformed_entry",
      "Unexpected lockup contentType inside playlist list.",
    );
  }

  const metadata = getRecord(getRecord(lockup, "metadata"), "lockupMetadataViewModel");
  const rawTitle = readText(metadata?.title);
  const context = getRecord(getRecord(lockup, "rendererContext"), "commandContext");
  const onTap = getRecord(context, "onTap");
  const navigationEndpoint = getRecord(onTap, "innertubeCommand");
  const watch = getRecord(navigationEndpoint, "watchEndpoint");

  const rawId = lockup.contentId;
  if (rawId !== undefined && rawId !== null && typeof rawId !== "string") {
    throw playlistError("invalid_video_id");
  }
  if (typeof rawId === "string" && rawId !== "" && !isValidSafeVideoId(rawId)) {
    throw playlistError("invalid_video_id");
  }

  if (watch) {
    if (watch.playlistId !== expectedPlaylistId) {
      throw playlistError("foreign_entry");
    }
    if (watch.index !== expectedPosition) {
      throw playlistError("index_mismatch", "Playlist lockup index is out of order.");
    }
    if (
      typeof watch.videoId !== "string" ||
      !isValidSafeVideoId(watch.videoId) ||
      watch.videoId !== rawId
    ) {
      throw playlistError(
        "malformed_entry",
        "Mismatched videoId in playlist lockup watchEndpoint.",
      );
    }

    return resolveLessonSlot({
      rawId,
      rawTitle,
      hasVerifiedWatchEvidence: true,
      allowExplicitNullId: false,
    });
  }

  if (onTap) {
    throw playlistError(
      "malformed_entry",
      "Playlist lockup navigation is missing watchEndpoint.",
    );
  }

  // Unclickable lockup slot (only valid when genuinely unavailable by title).
  return resolveLessonSlot({
    rawId: null,
    rawTitle,
    allowExplicitNullId: false,
  });
}

export function consumePageItems(
  items: unknown[],
  expectedPlaylistId: string,
  entries: { id: string | null; title: string }[],
  legacyContinuation?: string,
): string | undefined {
  if (items.length === 0) {
    throw playlistError("invalid_continuation", "Playlist page contains no items.");
  }

  let nextToken: string | undefined;
  let lessonsOnPage = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!isRecord(item)) {
      throw playlistError("malformed_entry", "Invalid item in playlist contents.");
    }

    const modernNext = getRecord(item, "continuationItemViewModel");
    const continuationItem = modernNext
      ? {
          continuationEndpoint: getRecord(
            getRecord(modernNext, "continuationCommand"),
            "innertubeCommand",
          ),
        }
      : getRecord(item, "continuationItemRenderer");

    if (continuationItem) {
      if (
        i !== items.length - 1 ||
        nextToken !== undefined ||
        legacyContinuation !== undefined
      ) {
        throw playlistError(
          "invalid_continuation",
          "Unexpected continuation item position in playlist contents.",
        );
      }
      nextToken = extractContinuationTokenFromItem(continuationItem);
      continue;
    }

    const lockup = getRecord(item, "lockupViewModel");
    const videoRenderer = getRecord(item, "playlistVideoRenderer");

    if (lockup && videoRenderer) {
      throw playlistError("malformed_entry", "Ambiguous dual renderer on playlist item.");
    }
    if (!lockup && !videoRenderer) {
      throw playlistError(
        "malformed_entry",
        "Unexpected renderer inside selected playlist list.",
      );
    }

    if (entries.length >= MAX_COURSE_ENTRIES) {
      throw playlistError("limit_exceeded");
    }

    const slot = lockup
      ? parseLockupRenderer(lockup, expectedPlaylistId, entries.length)
      : parseLessonRenderer(videoRenderer!, expectedPlaylistId, entries.length);

    entries.push(slot);
    lessonsOnPage += 1;
  }

  if (lessonsOnPage === 0) {
    throw playlistError("invalid_continuation", "Playlist page contained zero lesson entries.");
  }

  return nextToken ?? legacyContinuation;
}

export function extractBrowseContinuationPage(
  rawJson: string,
  expectedPlaylistId: string,
  expectedTargetId: string | undefined,
): { items: unknown[]; legacyContinuation?: string; targetId?: string } {
  if (
    typeof rawJson !== "string" ||
    rawJson.length === 0 ||
    rawJson.length > MAX_PLAYLIST_RESPONSE_CHARS
  ) {
    throw playlistError("invalid_response", "Invalid or oversized playlist continuation response.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw playlistError(
      "invalid_continuation",
      "Malformed JSON in playlist continuation response.",
    );
  }
  if (!isRecord(parsed)) {
    throw playlistError(
      "invalid_continuation",
      "Expected playlist continuation response to be an object.",
    );
  }

  checkPlaylistAlerts(parsed);

  const actionLists = [
    ...(getArray(parsed, "onResponseReceivedActions") ?? []),
    ...(getArray(parsed, "onResponseReceivedEndpoints") ?? []),
  ];

  const appendActions: JsonRecord[] = [];
  for (const act of actionLists) {
    const append = getRecord(act, "appendContinuationItemsAction");
    if (append) appendActions.push(append);
  }

  if (appendActions.length > 1) {
    throw playlistError(
      "invalid_continuation",
      "Ambiguous multiple appendContinuationItemsAction entries.",
    );
  }

  if (appendActions.length === 1) {
    const action = appendActions[0];
    let targetId: string | undefined;
    if (action.targetId !== undefined && action.targetId !== null) {
      if (typeof action.targetId !== "string" || !action.targetId.trim()) {
        throw playlistError("target_mismatch", "Invalid targetId in playlist continuation response.");
      }
      targetId = action.targetId;
      if (
        (targetId.startsWith("PL") && targetId !== expectedPlaylistId) ||
        (expectedTargetId !== undefined && targetId !== expectedTargetId)
      ) {
        throw playlistError("target_mismatch");
      }
    }

    const continuationItems = getArray(action, "continuationItems");
    if (!continuationItems) {
      throw playlistError(
        "invalid_continuation",
        "Missing continuationItems array in continuation response.",
      );
    }
    return { items: continuationItems, targetId };
  }

  const legacyCont = getRecord(
    getRecord(parsed, "continuationContents"),
    "playlistVideoListContinuation",
  );
  if (legacyCont) {
    if (
      legacyCont.playlistId !== undefined &&
      legacyCont.playlistId !== expectedPlaylistId
    ) {
      throw playlistError(
        "target_mismatch",
        "Continuation playlistId does not match the selected playlist.",
      );
    }
    const items = getArray(legacyCont, "contents");
    if (!items) {
      throw playlistError(
        "invalid_continuation",
        "Missing contents in playlistVideoListContinuation.",
      );
    }
    return {
      items,
      legacyContinuation: extractLegacyRendererContinuation(legacyCont),
    };
  }

  throw playlistError("invalid_continuation");
}
