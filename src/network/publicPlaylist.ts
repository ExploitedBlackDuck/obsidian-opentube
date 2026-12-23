import { sanitizeText } from "../security/sanitizer";
import {
  buildChannelUrl,
  isPlaylist,
  isValidVideoId,
  parseChannelInput,
} from "../security/urlValidator";
import { Course, MAX_COURSE_ENTRIES, parseCourse } from "../services/courses";

const BROWSE_CONTINUATION_URL = "https://www.youtube.com/youtubei/v1/browse";
const DEFAULT_PUBLIC_WEB_CLIENT_VERSION = "2.20261201.01.00";
const MAX_RESPONSE_CHARS = 16_000_000;
const MAX_CONTINUATION_TOKEN_LENGTH = 4096;

const CLIENT_VERSION_REGEX = /^[0-9][0-9A-Za-z._-]{3,63}$/;
const YT_INITIAL_DATA_ASSIGN_REGEX =
  /(?:var\s+ytInitialData|window\[["']ytInitialData["']\]|(?:^|[;\s>])ytInitialData)\s*=\s*\{/;
const UNAVAILABLE_TITLE_REGEX = /^\[?(?:private|deleted|unavailable) video\]?$/i;
const HIDDEN_UNAVAILABLE_ALERT_REGEX =
  /\b\d+\s+unavailable\s+videos?\s+(?:is|are)\s+hidden\b/i;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getRecord(parent: unknown, key: string): JsonRecord | undefined {
  if (!isRecord(parent)) return undefined;
  const child = parent[key];
  return isRecord(child) ? child : undefined;
}

function getArray(parent: unknown, key: string): unknown[] | undefined {
  if (!isRecord(parent)) return undefined;
  const child = parent[key];
  return Array.isArray(child) ? child : undefined;
}

function readText(node: unknown): string {
  if (typeof node === "string") return node;
  if (!isRecord(node)) return "";
  if (typeof node.simpleText === "string") return node.simpleText;
  if (typeof node.content === "string") return node.content;
  if (Array.isArray(node.runs)) {
    let out = "";
    for (const run of node.runs) {
      if (!isRecord(run) || typeof run.text !== "string") {
        throw new Error("Malformed text run in playlist data.");
      }
      out += run.text;
    }
    return out;
  }
  return "";
}

/**
 * Extracts `ytInitialData` from static YouTube playlist HTML by scanning a single
 * balanced JSON object literal and parsing strictly via `JSON.parse`.
 */
function extractYtInitialData(html: string): JsonRecord {
  if (typeof html !== "string" || html.length === 0 || html.length > MAX_RESPONSE_CHARS) {
    throw new Error("Invalid or oversized playlist page response.");
  }

  const match = YT_INITIAL_DATA_ASSIGN_REGEX.exec(html);
  if (!match) {
    throw new Error("Unable to locate ytInitialData on playlist page.");
  }

  const startIdx = match.index + match[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let endIdx = -1;

  for (let i = startIdx; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }

  if (endIdx === -1) {
    throw new Error("Truncated ytInitialData JSON on playlist page.");
  }

  let cursor = endIdx + 1;
  while (cursor < html.length && /\s/.test(html[cursor])) {
    cursor += 1;
  }
  if (cursor < html.length && html[cursor] !== ";" && html[cursor] !== "<") {
    throw new Error("Unexpected trailing expression after ytInitialData.");
  }

  if (YT_INITIAL_DATA_ASSIGN_REGEX.test(html.slice(cursor))) {
    throw new Error("Ambiguous duplicate ytInitialData blocks on playlist page.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(html.slice(startIdx, endIdx + 1));
  } catch {
    throw new Error("Malformed ytInitialData JSON on playlist page.");
  }

  if (!isRecord(parsed)) {
    throw new Error("Expected ytInitialData to be a JSON object.");
  }
  return parsed;
}

function extractWebClientVersion(html: string, initialData: JsonRecord): string {
  const htmlPatterns = [
    /"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/,
    /"INNERTUBE_CONTEXT_CLIENT_VERSION"\s*:\s*"([^"]+)"/,
  ];
  for (const pattern of htmlPatterns) {
    const match = pattern.exec(html);
    if (match && CLIENT_VERSION_REGEX.test(match[1])) {
      return match[1];
    }
  }

  const responseContext = getRecord(initialData, "responseContext");
  const tracking = getArray(responseContext, "serviceTrackingParams") ?? [];
  for (const group of tracking) {
    const params = getArray(group, "params") ?? [];
    for (const param of params) {
      if (!isRecord(param)) continue;
      if (
        (param.key === "cver" || param.key === "client.version") &&
        typeof param.value === "string" &&
        CLIENT_VERSION_REGEX.test(param.value)
      ) {
        return param.value;
      }
    }
  }

  return DEFAULT_PUBLIC_WEB_CLIENT_VERSION;
}

function parseVideoCountText(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^no\s+videos$/i.test(trimmed)) return 0;
  const match = /^(\d{1,3}(?:,\d{3})*|\d+)\s+videos?$/i.exec(trimmed);
  if (!match) return undefined;
  const count = Number(match[1].replace(/,/g, ""));
  return Number.isSafeInteger(count) ? count : undefined;
}

function extractDeclaredVideoCount(initialData: JsonRecord): number | undefined {
  const counts: number[] = [];

  const header = getRecord(initialData, "header");
  const playlistHeader = getRecord(header, "playlistHeaderRenderer");
  if (playlistHeader) {
    const fromNumVideos = parseVideoCountText(readText(playlistHeader.numVideosText));
    if (fromNumVideos !== undefined) counts.push(fromNumVideos);

    const byline = getArray(playlistHeader, "byline") ?? [];
    for (const item of byline) {
      const bylineRenderer = getRecord(item, "playlistBylineRenderer");
      const count = bylineRenderer ? parseVideoCountText(readText(bylineRenderer.text)) : undefined;
      if (count !== undefined) counts.push(count);
    }
  }

  const pageHeader = getRecord(header, "pageHeaderRenderer");
  const headerVm = getRecord(getRecord(pageHeader, "content"), "pageHeaderViewModel");
  const metaVm = getRecord(getRecord(headerVm, "metadata"), "contentMetadataViewModel");
  for (const row of getArray(metaVm, "metadataRows") ?? []) {
    for (const part of getArray(row, "metadataParts") ?? []) {
      const textObj = isRecord(part) ? part.text : undefined;
      const count = parseVideoCountText(readText(textObj));
      if (count !== undefined) counts.push(count);
    }
  }

  const sidebarItems = getArray(
    getRecord(getRecord(initialData, "sidebar"), "playlistSidebarRenderer"),
    "items",
  ) ?? [];
  for (const item of sidebarItems) {
    const primary = getRecord(item, "playlistSidebarPrimaryInfoRenderer");
    const stats = getArray(primary, "stats") ?? [];
    if (stats.length > 0) {
      const count = parseVideoCountText(readText(stats[0]));
      if (count !== undefined) counts.push(count);
    }
  }

  if (counts.length === 0) return undefined;
  const first = counts[0];
  if (counts.some((c) => c !== first)) {
    throw new Error("Conflicting playlist video counts in page metadata.");
  }
  return first;
}

function checkAlerts(initialData: JsonRecord): void {
  const alerts = getArray(initialData, "alerts") ?? [];
  for (const entry of alerts) {
    const renderer =
      getRecord(entry, "alertRenderer") ?? getRecord(entry, "alertWithButtonRenderer");
    if (!renderer) continue;
    if (renderer.type === "ERROR") {
      throw new Error("Playlist page reported an error.");
    }
    const text = readText(renderer.text);
    if (HIDDEN_UNAVAILABLE_ALERT_REGEX.test(text)) {
      throw new Error("Playlist omits hidden unavailable videos; result is incomplete.");
    }
  }
}

function extractPlaylistTitle(initialData: JsonRecord, fallbackId: string): string {
  const header = getRecord(initialData, "header");
  const playlistHeader = getRecord(header, "playlistHeaderRenderer");
  const pageHeader = getRecord(header, "pageHeaderRenderer");
  const pageHeaderVm = getRecord(getRecord(pageHeader, "content"), "pageHeaderViewModel");
  const dynamicTitle = getRecord(getRecord(pageHeaderVm, "title"), "dynamicTextViewModel");
  const metadata = getRecord(getRecord(initialData, "metadata"), "playlistMetadataRenderer");
  const microformat = getRecord(
    getRecord(initialData, "microformat"),
    "microformatDataRenderer",
  );

  const sidebarItems = getArray(
    getRecord(getRecord(initialData, "sidebar"), "playlistSidebarRenderer"),
    "items",
  ) ?? [];
  let sidebarTitle = "";
  for (const item of sidebarItems) {
    const primary = getRecord(item, "playlistSidebarPrimaryInfoRenderer");
    if (primary) {
      sidebarTitle = readText(primary.title);
      if (sidebarTitle) break;
    }
  }

  const candidates = [
    playlistHeader ? readText(playlistHeader.title) : "",
    dynamicTitle ? readText(dynamicTitle.text) : "",
    pageHeader && typeof pageHeader.pageTitle === "string" ? pageHeader.pageTitle : "",
    metadata && typeof metadata.title === "string" ? metadata.title : "",
    sidebarTitle,
    microformat && typeof microformat.title === "string" ? microformat.title : "",
  ];

  for (const candidate of candidates) {
    const clean = sanitizeText(candidate, 160);
    if (clean) return clean;
  }
  return fallbackId;
}

function verifyPagePlaylistIdentity(
  initialData: JsonRecord,
  selectedTab: JsonRecord,
  listRenderer: JsonRecord,
  expectedId: string,
): void {
  let confirmed = false;

  const checkId = (value: unknown): void => {
    if (value === undefined || value === null) return;
    if (typeof value !== "string" || value !== expectedId) {
      throw new Error("Playlist page does not match the requested playlist ID.");
    }
    confirmed = true;
  };

  checkId(listRenderer.playlistId);

  if (typeof listRenderer.targetId === "string" && listRenderer.targetId.startsWith("PL")) {
    checkId(listRenderer.targetId);
  }

  const playlistHeader = getRecord(getRecord(initialData, "header"), "playlistHeaderRenderer");
  if (playlistHeader) {
    checkId(playlistHeader.playlistId);
  }

  const browseEndpoint = getRecord(getRecord(selectedTab, "endpoint"), "browseEndpoint");
  if (browseEndpoint && browseEndpoint.browseId !== undefined) {
    if (
      typeof browseEndpoint.browseId !== "string" ||
      (browseEndpoint.browseId !== `VL${expectedId}` && browseEndpoint.browseId !== expectedId)
    ) {
      throw new Error("Selected tab does not match the requested playlist.");
    }
    confirmed = true;
  }

  const microformat = getRecord(
    getRecord(initialData, "microformat"),
    "microformatDataRenderer",
  );
  if (microformat && microformat.urlCanonical !== undefined) {
    if (typeof microformat.urlCanonical !== "string") {
      throw new Error("Invalid canonical URL in playlist metadata.");
    }
    // Some public pages label the canonical link HTTP. Compare the ID only.
    // Never fetch metadata-provided links or relax the input URL policy.
    const canonical = microformat.urlCanonical.replace(/^http:\/\/www\.youtube\.com\/playlist\?/, "https://www.youtube.com/playlist?");
    const parsedCanonical = parseChannelInput(canonical);
    if (parsedCanonical.kind !== "channel_id" || parsedCanonical.channelId !== expectedId) {
      throw new Error("Canonical playlist URL does not match the requested playlist.");
    }
    confirmed = true;
  }

  const sidebarItems = getArray(
    getRecord(getRecord(initialData, "sidebar"), "playlistSidebarRenderer"),
    "items",
  ) ?? [];
  for (const item of sidebarItems) {
    const primary = getRecord(item, "playlistSidebarPrimaryInfoRenderer");
    const runs = getArray(getRecord(primary, "title"), "runs") ?? [];
    for (const run of runs) {
      const watchEndpoint = getRecord(getRecord(run, "navigationEndpoint"), "watchEndpoint");
      if (watchEndpoint && watchEndpoint.playlistId !== undefined) {
        checkId(watchEndpoint.playlistId);
      }
    }
  }

  if (!confirmed) {
    throw new Error("Unable to verify playlist identity on the returned page.");
  }
}

function locateSelectedPlaylistList(
  initialData: JsonRecord,
  expectedPlaylistId: string,
): { selectedTab: JsonRecord; listRenderer: JsonRecord } {
  const browseResults = getRecord(
    getRecord(initialData, "contents"),
    "twoColumnBrowseResultsRenderer",
  );
  const tabs = getArray(browseResults, "tabs");
  if (!tabs || tabs.length === 0) {
    throw new Error("Playlist browse tabs are missing.");
  }

  const tabRenderers: JsonRecord[] = [];
  for (const tab of tabs) {
    const tr = getRecord(tab, "tabRenderer");
    if (tr) tabRenderers.push(tr);
  }

  const explicitlySelected = tabRenderers.filter((tr) => tr.selected === true);
  let selectedTab: JsonRecord;
  if (explicitlySelected.length === 1) {
    selectedTab = explicitlySelected[0];
  } else if (
    explicitlySelected.length === 0 &&
    tabRenderers.length === 1 &&
    tabRenderers[0].selected !== false
  ) {
    selectedTab = tabRenderers[0];
  } else {
    throw new Error("Could not uniquely determine the selected playlist tab.");
  }

  const sectionContents = getArray(
    getRecord(getRecord(selectedTab, "content"), "sectionListRenderer"),
    "contents",
  );
  if (!sectionContents || sectionContents.length === 0) {
    throw new Error("Selected playlist tab has no section contents.");
  }

  const matchingLists: JsonRecord[] = [];
  for (const section of sectionContents) {
    const itemSection = getRecord(section, "itemSectionRenderer");
    if (!itemSection) continue;
    const rows = getArray(itemSection, "contents") ?? [];
    // Newer public pages put the lessons in an item section. A continuation
    // outside that section is for recommendations, never additional lessons.
    if (rows.some(row => getRecord(row,"lockupViewModel"))) {
      matchingLists.push({contents:rows});
      continue;
    }
    for (const content of rows) {
      const candidate = getRecord(content, "playlistVideoListRenderer");
      if (!candidate) continue;
      if (
        candidate.playlistId !== undefined &&
        candidate.playlistId !== expectedPlaylistId
      ) {
        continue;
      }
      matchingLists.push(candidate);
    }
  }

  if (matchingLists.length !== 1) {
    throw new Error("Expected exactly one playlist video list in the selected tab.");
  }

  return { selectedTab, listRenderer: matchingLists[0] };
}

function extractContinuationTokenFromItem(continuationItem: JsonRecord): string {
  const endpoint = getRecord(continuationItem, "continuationEndpoint");
  if (!endpoint) {
    throw new Error("Continuation item is missing continuationEndpoint.");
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

  throw new Error("Continuation item does not contain a valid continuation token.");
}

function extractLegacyRendererContinuation(renderer: JsonRecord): string | undefined {
  const continuations = getArray(renderer, "continuations");
  if (!continuations || continuations.length === 0) return undefined;
  if (continuations.length !== 1) {
    throw new Error("Ambiguous multiple continuations on playlist renderer.");
  }
  const nextData = getRecord(continuations[0], "nextContinuationData");
  if (!nextData || typeof nextData.continuation !== "string") {
    throw new Error("Malformed nextContinuationData on playlist renderer.");
  }
  return validateToken(nextData.continuation);
}

function validateToken(token: string): string {
  if (
    !token ||
    token !== token.trim() ||
    token.length > MAX_CONTINUATION_TOKEN_LENGTH
  ) {
    throw new Error("Invalid playlist continuation token.");
  }
  return token;
}

interface OrderTracker {
  lastDisplayIndex: number;
  lastWatchIndex: number;
}

function parseLessonRenderer(
  renderer: JsonRecord,
  expectedPlaylistId: string,
  currentCount: number,
  tracker: OrderTracker,
): { id: string | null; title: string } {
  const hasKnownShape =
    "videoId" in renderer ||
    "title" in renderer ||
    "isPlayable" in renderer ||
    "index" in renderer;
  if (!hasKnownShape) {
    throw new Error("Malformed playlistVideoRenderer entry.");
  }

  if (renderer.index !== undefined && renderer.index !== null) {
    const idxText = readText(renderer.index).trim();
    if (idxText !== "") {
      if (!/^\d+$/.test(idxText)) {
        throw new Error("Invalid playlist item index.");
      }
      const displayIdx = Number(idxText);
      if (
        !Number.isSafeInteger(displayIdx) ||
        displayIdx <= tracker.lastDisplayIndex ||
        displayIdx > currentCount + 1
      ) {
        throw new Error("Playlist items are out of order or missing.");
      }
      tracker.lastDisplayIndex = displayIdx;
    }
  }

  const watchEndpoint = getRecord(
    getRecord(renderer, "navigationEndpoint"),
    "watchEndpoint",
  );
  if (watchEndpoint) {
    if (
      watchEndpoint.playlistId !== undefined &&
      watchEndpoint.playlistId !== expectedPlaylistId
    ) {
      throw new Error("Playlist entry belongs to a foreign playlist.");
    }
    if (watchEndpoint.index !== undefined && watchEndpoint.index !== null) {
      if (
        typeof watchEndpoint.index !== "number" ||
        !Number.isSafeInteger(watchEndpoint.index) ||
        watchEndpoint.index <= tracker.lastWatchIndex ||
        watchEndpoint.index > currentCount
      ) {
        throw new Error("Playlist watchEndpoint index is out of order.");
      }
      tracker.lastWatchIndex = watchEndpoint.index;
    }
  }

  const rawTitle = sanitizeText(readText(renderer.title), 240);
  const rawId = renderer.videoId;

  if (rawId !== undefined && rawId !== null && typeof rawId !== "string") {
    throw new Error("Invalid videoId type in playlist entry.");
  }
  if (typeof rawId === "string" && rawId !== "" && (rawId !== rawId.trim() || !isValidVideoId(rawId))) {
    throw new Error("Invalid YouTube video ID in playlist entry.");
  }
  if (
    typeof rawId === "string" &&
    rawId !== "" &&
    watchEndpoint &&
    watchEndpoint.videoId !== undefined &&
    watchEndpoint.videoId !== rawId
  ) {
    throw new Error("Mismatched videoId in playlist entry watchEndpoint.");
  }

  const isUnplayable =
    renderer.isPlayable === false ||
    !rawId ||
    UNAVAILABLE_TITLE_REGEX.test(rawTitle);

  if (isUnplayable) {
    return {
      id: null,
      title: rawTitle || "Unavailable lesson",
    };
  }

  return {
    id: rawId,
    title: rawTitle || rawId,
  };
}

function consumePageItems(
  items: unknown[],
  expectedPlaylistId: string,
  entries: { id: string | null; title: string }[],
  tracker: OrderTracker,
  legacyContinuation?: string,
): string | undefined {
  if (items.length === 0) {
    throw new Error("Playlist page contains no items.");
  }

  let nextToken: string | undefined;
  let lessonsOnPage = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!isRecord(item)) {
      throw new Error("Invalid item in playlist contents.");
    }

    const modernNext = getRecord(item, "continuationItemViewModel");
    const continuationItem = modernNext
      ? {continuationEndpoint:getRecord(getRecord(modernNext,"continuationCommand"),"innertubeCommand")}
      : getRecord(item, "continuationItemRenderer");
    if (continuationItem) {
      if (i !== items.length - 1 || nextToken !== undefined || legacyContinuation !== undefined) {
        throw new Error("Unexpected continuation item position in playlist contents.");
      }
      nextToken = extractContinuationTokenFromItem(continuationItem);
      continue;
    }

    const lockup = getRecord(item,"lockupViewModel");
    let videoRenderer = getRecord(item, "playlistVideoRenderer");
    if (lockup) {
      const context = getRecord(getRecord(lockup,"rendererContext"),"commandContext");
      const navigationEndpoint = getRecord(getRecord(context,"onTap"),"innertubeCommand");
      const watch = getRecord(navigationEndpoint,"watchEndpoint");
      const metadata = getRecord(getRecord(lockup,"metadata"),"lockupMetadataViewModel");
      const title = readText(metadata?.title);
      if (lockup.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO" || videoRenderer ||
          (!UNAVAILABLE_TITLE_REGEX.test(title) &&
            (!watch || watch.playlistId !== expectedPlaylistId || watch.index !== entries.length ||
             !watch.videoId || watch.videoId !== lockup.contentId))) {
        throw Error("Could not verify the playlist order. Try a local export.");
      }
      videoRenderer = {title,videoId:lockup.contentId,navigationEndpoint};
    }
    if (!videoRenderer) {
      throw new Error("Unexpected renderer inside selected playlist list.");
    }

    if (entries.length >= MAX_COURSE_ENTRIES) {
      throw new Error(`Playlist exceeds the ${MAX_COURSE_ENTRIES}-lesson limit.`);
    }

    entries.push(
      parseLessonRenderer(videoRenderer, expectedPlaylistId, entries.length, tracker),
    );
    lessonsOnPage += 1;
  }

  if (lessonsOnPage === 0) {
    throw new Error("Playlist page contained zero lesson entries.");
  }

  return nextToken ?? legacyContinuation;
}

function extractBrowseContinuationPage(
  rawJson: string,
  expectedPlaylistId: string,
  expectedTargetId: string | undefined,
): { items: unknown[]; legacyContinuation?: string; targetId?: string } {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > MAX_RESPONSE_CHARS) {
    throw new Error("Invalid or oversized playlist continuation response.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Malformed JSON in playlist continuation response.");
  }
  if (!isRecord(parsed)) {
    throw new Error("Expected playlist continuation response to be an object.");
  }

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
    throw new Error("Ambiguous multiple appendContinuationItemsAction entries.");
  }

  if (appendActions.length === 1) {
    const action = appendActions[0];
    let targetId: string | undefined;
    if (action.targetId !== undefined && action.targetId !== null) {
      if (typeof action.targetId !== "string" || !action.targetId.trim()) {
        throw new Error("Invalid targetId in playlist continuation response.");
      }
      targetId = action.targetId;
      if (
        (targetId.startsWith("PL") && targetId !== expectedPlaylistId) ||
        (expectedTargetId !== undefined && targetId !== expectedTargetId)
      ) {
        throw new Error("Continuation response targetId does not match the selected playlist.");
      }
    }

    const continuationItems = getArray(action, "continuationItems");
    if (!continuationItems) {
      throw new Error("Missing continuationItems array in continuation response.");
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
      throw new Error("Continuation playlistId does not match the selected playlist.");
    }
    const items = getArray(legacyCont, "contents");
    if (!items) {
      throw new Error("Missing contents in playlistVideoListContinuation.");
    }
    return {
      items,
      legacyContinuation: extractLegacyRendererContinuation(legacyCont),
    };
  }

  throw new Error("Unrecognized playlist continuation response format.");
}

/**
 * Directly imports a full public YouTube playlist by URL without an API key,
 * cookies, credentials, or external helpers. Fails closed on incomplete or
 * mismatched pages, continuation loops, aborts, or playlists over 5,000 slots.
 */
export async function fetchPublicPlaylist(
  input: string,
  signal: AbortSignal,
  request: (url: string, body?: string) => Promise<string>,
): Promise<Course> {
  const parsed = parseChannelInput(input);
  if (parsed.kind !== "channel_id" || !isPlaylist(parsed.channelId)) {
    throw new Error("Enter a public YouTube playlist URL.");
  }
  const playlistId = parsed.channelId;

  if (signal.aborted) {
    throw new Error("Import cancelled.");
  }

  const playlistUrl = buildChannelUrl(playlistId);
  const html = await request(playlistUrl);
  if (signal.aborted) {
    throw new Error("Import cancelled.");
  }

  const initialData = extractYtInitialData(html);
  checkAlerts(initialData);

  const declaredTotal = extractDeclaredVideoCount(initialData);
  if (declaredTotal !== undefined) {
    if (declaredTotal < 1 || declaredTotal > MAX_COURSE_ENTRIES) {
      throw new Error(`Playlist must contain between 1 and ${MAX_COURSE_ENTRIES} entries.`);
    }
  }

  const { selectedTab, listRenderer } = locateSelectedPlaylistList(initialData, playlistId);
  verifyPagePlaylistIdentity(initialData, selectedTab, listRenderer, playlistId);

  const initialItems = getArray(listRenderer, "contents");
  if (!initialItems) {
    throw new Error("Playlist video list has no contents.");
  }

  let expectedTargetId =
    typeof listRenderer.targetId === "string" && listRenderer.targetId.trim()
      ? listRenderer.targetId
      : undefined;

  const clientVersion = extractWebClientVersion(html, initialData);
  const title = extractPlaylistTitle(initialData, playlistId);
  const entries: { id: string | null; title: string }[] = [];
  const tracker: OrderTracker = { lastDisplayIndex: 0, lastWatchIndex: -1 };
  const seenTokens = new Set<string>();

  let nextToken = consumePageItems(
    initialItems,
    playlistId,
    entries,
    tracker,
    extractLegacyRendererContinuation(listRenderer),
  );

  while (nextToken) {
    if (signal.aborted) {
      throw new Error("Import cancelled.");
    }
    if (seenTokens.size >= 100) throw Error("Too many playlist pages.");
    if (seenTokens.has(nextToken)) {
      throw new Error("Playlist continuation loop detected.");
    }
    if (declaredTotal !== undefined && entries.length >= declaredTotal) {
      throw new Error("Playlist continuation exceeded declared playlist count.");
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
      throw new Error("Import cancelled.");
    }

    const contPage = extractBrowseContinuationPage(pageJson, playlistId, expectedTargetId);
    if (contPage.targetId && !expectedTargetId) {
      expectedTargetId = contPage.targetId;
    }

    nextToken = consumePageItems(
      contPage.items,
      playlistId,
      entries,
      tracker,
      contPage.legacyContinuation,
    );
  }

  if (declaredTotal === undefined) {
    throw new Error("Couldn't verify the full lesson count. Try a local export.");
  }
  if (entries.length !== declaredTotal) {
    throw new Error("Playlist response is incomplete: entry count does not match declared total.");
  }

  const normalizedPayload: Record<string, unknown> = {
    id: playlistId,
    title,
    entries,
    playlist_count: declaredTotal,
  };

  return parseCourse(JSON.stringify(normalizedPayload));
}
