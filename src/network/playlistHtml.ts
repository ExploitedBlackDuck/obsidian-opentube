import { sanitizeText } from "../security/sanitizer";
import { parseChannelInput } from "../security/urlValidator";
import {
  isRecord,
  MAX_COURSE_TITLE_LENGTH,
  MAX_PLAYLIST_RESPONSE_CHARS,
  playlistError,
} from "../services/courseRules";

export type JsonRecord = Record<string, unknown>;

const CLIENT_VERSION_REGEX = /^[0-9][0-9A-Za-z._-]{3,63}$/;

const HIDDEN_UNAVAILABLE_PATTERNS: readonly RegExp[] = [
  /\b\d+\s+unavailable\s+videos?\s+(?:is|are)\s+hidden\b/i,
  /\bunavailable\s+videos?\s+(?:is|are)\s+hidden\b/i,
  /\bnicht\s+verf[uü]gbare?\s+videos?\s+(?:ist|sind|werden)\s+ausgeblendet\b/i,
  /\bvid[eé]os?\s+non\s+disponibles?\s+(?:est|sont)\s+masqu[eé]es?\b/i,
  /\bv[ií]deos?\s+no\s+disponibles?\s+(?:se\s+han?\s+ocultado|est[aá]n?\s+ocultos?)\b/i,
];

export function getRecord(parent: unknown, key: string): JsonRecord | undefined {
  if (!isRecord(parent)) return undefined;
  const child = parent[key];
  return isRecord(child) ? child : undefined;
}

export function getArray(parent: unknown, key: string): unknown[] | undefined {
  if (!isRecord(parent)) return undefined;
  const child = parent[key];
  return Array.isArray(child) ? child : undefined;
}

export function readText(node: unknown): string {
  if (typeof node === "string") return node;
  if (!isRecord(node)) return "";
  if (typeof node.simpleText === "string") return node.simpleText;
  if (typeof node.content === "string") return node.content;
  if (Array.isArray(node.runs)) {
    let out = "";
    for (const run of node.runs) {
      if (!isRecord(run) || typeof run.text !== "string") {
        throw playlistError("malformed_initial_data", "Malformed text run in playlist data.");
      }
      out += run.text;
    }
    return out;
  }
  return "";
}

function scanBalancedJsonObject(source: string, startBraceIdx: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startBraceIdx; i < source.length; i += 1) {
    const ch = source[i];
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
        return i;
      }
    }
  }
  return -1;
}

function skipJsString(source: string, quoteIdx: number): number {
  const quote = source[quoteIdx];
  let escaped = false;
  for (let i = quoteIdx + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
  }
  return source.length;
}

const SCRIPT_ASSIGN_AT_POS =
  /^(?:(?:var|let|const)\s+ytInitialData|window\[["']ytInitialData["']\]|ytInitialData)\s*=(?!=)\s*\{/;

function findScriptTagEnd(html: string, openIdx: number): { end: number; hasSrc: boolean } {
  let quote: string | null = null;
  for (let i = openIdx + 7; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ">") {
      const attrs = html.slice(openIdx + 7, i);
      const hasSrc = /(?:^|\s)src\s*=/i.test(attrs);
      return { end: i, hasSrc };
    }
  }
  return { end: -1, hasSrc: false };
}

/**
 * Extracts a single live `ytInitialData` JSON object from inline `<script>` elements
 * while ignoring HTML comments (`<!-- ... -->`), JS single-line and block comments,
 * JS string literals, and external `<script src="...">` tags.
 */
export function extractYtInitialData(html: string): JsonRecord {
  if (
    typeof html !== "string" ||
    html.length === 0 ||
    html.length > MAX_PLAYLIST_RESPONSE_CHARS
  ) {
    throw playlistError("invalid_response");
  }

  const slices: string[] = [];
  let i = 0;

  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const closeComment = html.indexOf("-->", i + 4);
      if (closeComment === -1) break;
      i = closeComment + 3;
      continue;
    }

    if (
      html[i] === "<" &&
      /^<script(?:\s|>)/i.test(html.slice(i, i + 8))
    ) {
      const tag = findScriptTagEnd(html, i);
      if (tag.end === -1) break;
      i = tag.end + 1;

      if (tag.hasSrc) {
        const closeExternal = html.slice(i).search(/<\/script\s*>/i);
        if (closeExternal === -1) break;
        i += closeExternal + 9;
        continue;
      }

      // Scan inline JS body
      let atStatementBoundary = true;
      while (i < html.length) {
        const ch = html[i];
        if (/\s/.test(ch)) {
          if (ch === "\n" || ch === "\r") atStatementBoundary = true;
          i += 1;
          continue;
        }

        if (ch === "<" && /^<\/script(?:\s|>)/i.test(html.slice(i, i + 10))) {
          const closeGt = html.indexOf(">", i + 8);
          i = closeGt === -1 ? html.length : closeGt + 1;
          break;
        }

        if (ch === "/" && html[i + 1] === "/") {
          i += 2;
          while (i < html.length && html[i] !== "\n" && html[i] !== "\r") {
            if (html[i] === "<" && /^<\/script(?:\s|>)/i.test(html.slice(i, i + 10))) {
              break;
            }
            i += 1;
          }
          atStatementBoundary = true;
          continue;
        }

        if (ch === "/" && html[i + 1] === "*") {
          const closeBlock = html.indexOf("*/", i + 2);
          if (closeBlock === -1) {
            throw playlistError("truncated_initial_data", "Unclosed script block comment.");
          }
          i = closeBlock + 2;
          continue;
        }

        if (ch === '"' || ch === "'" || ch === "`") {
          i = skipJsString(html, i);
          atStatementBoundary = false;
          continue;
        }

        if (atStatementBoundary) {
          const probe = html.slice(i, i + 64);
          const assignMatch = SCRIPT_ASSIGN_AT_POS.exec(probe);
          if (assignMatch) {
            const braceStart = i + assignMatch[0].length - 1;
            const braceEnd = scanBalancedJsonObject(html, braceStart);
            if (braceEnd === -1) {
              throw playlistError("truncated_initial_data");
            }

            let after = braceEnd + 1;
            while (after < html.length && /\s/.test(html[after])) {
              after += 1;
            }
            if (
              after < html.length &&
              html[after] !== ";" &&
              !(html[after] === "<" && /^<\/script(?:\s|>)/i.test(html.slice(after, after + 10)))
            ) {
              throw playlistError(
                "malformed_initial_data",
                "Unexpected trailing expression after ytInitialData.",
              );
            }

            slices.push(html.slice(braceStart, braceEnd + 1));
            i = after < html.length && html[after] === ";" ? after + 1 : after;
            atStatementBoundary = true;
            continue;
          }
        }

        atStatementBoundary = ch === ";" || ch === "{" || ch === "}";
        i += 1;
      }
      continue;
    }

    i += 1;
  }

  if (slices.length === 0) {
    throw playlistError("missing_initial_data");
  }
  if (slices.length > 1) {
    throw playlistError("duplicate_initial_data");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(slices[0]);
  } catch {
    throw playlistError("malformed_initial_data");
  }

  if (!isRecord(parsed)) {
    throw playlistError("malformed_initial_data", "Expected ytInitialData to be a JSON object.");
  }
  return parsed;
}

/**
 * Extracts the live public WEB client version reported by the playlist page itself
 * (`ytcfg` or `ytInitialData.responseContext`). Returns `undefined` when absent so
 * multi-page continuation callers fail closed instead of sending a stale fallback.
 */
export function extractWebClientVersion(
  html: string,
  initialData: JsonRecord,
): string | undefined {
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

  return undefined;
}

const ZERO_VIDEOS_REGEX =
  /^(?:no\s+videos?|keine\s+videos?|aucune\s+vid[eé]o|sin\s+v[ií]deos?|sem\s+v[ií]deos?)$/i;

const GROUPED_NUMBER_SOURCE = "(?:\\d{1,3}(?:[,.'’\\s\\u00A0\\u202F]\\d{3})+|\\d+)";
const VIDEO_WORD_SOURCE =
  "(?:videos?|vid[eé]os?|v[ií]deos?|film(?:y|[oó]w)?|видео|本の動画|動画|개의\\s*동영상|동영상|个?视频|部影片|個影片)";

const COUNT_BEFORE_WORD_REGEX = new RegExp(
  `^(${GROUPED_NUMBER_SOURCE})[\\s\\u00A0\\u202F]*${VIDEO_WORD_SOURCE}$`,
  "iu",
);
const WORD_BEFORE_COUNT_REGEX = new RegExp(
  `^${VIDEO_WORD_SOURCE}[:\\s\\u00A0\\u202F]+(${GROUPED_NUMBER_SOURCE})$`,
  "iu",
);

export function parseVideoCountText(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (ZERO_VIDEOS_REGEX.test(trimmed)) return 0;

  const match =
    COUNT_BEFORE_WORD_REGEX.exec(trimmed) ?? WORD_BEFORE_COUNT_REGEX.exec(trimmed);
  if (!match) return undefined;

  const digitsOnly = match[1].replace(/[,.'’\s\u00A0\u202F]/g, "");
  if (!/^\d+$/.test(digitsOnly)) return undefined;
  const count = Number(digitsOnly);
  return Number.isSafeInteger(count) ? count : undefined;
}

export function extractDeclaredVideoCount(initialData: JsonRecord): number | undefined {
  const counts: number[] = [];

  const header = getRecord(initialData, "header");
  const playlistHeader = getRecord(header, "playlistHeaderRenderer");
  if (playlistHeader) {
    const fromNumVideos = parseVideoCountText(readText(playlistHeader.numVideosText));
    if (fromNumVideos !== undefined) counts.push(fromNumVideos);

    const byline = getArray(playlistHeader, "byline") ?? [];
    for (const item of byline) {
      const bylineRenderer = getRecord(item, "playlistBylineRenderer");
      const count = bylineRenderer
        ? parseVideoCountText(readText(bylineRenderer.text))
        : undefined;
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

  const sidebarItems =
    getArray(
      getRecord(getRecord(initialData, "sidebar"), "playlistSidebarRenderer"),
      "items",
    ) ?? [];
  for (const item of sidebarItems) {
    const primary = getRecord(item, "playlistSidebarPrimaryInfoRenderer");
    for (const stat of getArray(primary, "stats") ?? []) {
      const count = parseVideoCountText(readText(stat));
      if (count !== undefined) counts.push(count);
    }
  }

  if (counts.length === 0) return undefined;
  const first = counts[0];
  if (counts.some((c) => c !== first)) {
    throw playlistError(
      "count_mismatch",
      "Conflicting playlist video counts in page metadata.",
    );
  }
  return first;
}

function inspectAlertRenderer(renderer: JsonRecord): void {
  if (
    typeof renderer.type === "string" &&
    renderer.type.toUpperCase() === "ERROR"
  ) {
    throw playlistError("alert_error");
  }
  const text = readText(renderer.text ?? renderer.responseText);
  if (HIDDEN_UNAVAILABLE_PATTERNS.some((pattern) => pattern.test(text))) {
    throw playlistError("hidden_unavailable");
  }
}

function inspectAlertList(alerts: unknown[] | undefined): void {
  for (const entry of alerts ?? []) {
    if (!isRecord(entry)) continue;
    const renderer =
      getRecord(entry, "alertRenderer") ??
      getRecord(entry, "alertWithButtonRenderer");
    if (renderer) {
      inspectAlertRenderer(renderer);
    }
  }
}

/**
 * Rejects error payloads and hidden-unavailable-video alerts on both the initial
 * playlist page and `youtubei/v1/browse` continuation payloads.
 */
export function checkPlaylistAlerts(payload: JsonRecord): void {
  if (payload.error !== undefined && payload.error !== null) {
    throw playlistError("alert_error", "Playlist endpoint returned an error payload.");
  }

  inspectAlertList(getArray(payload, "alerts"));

  const legacyCont = getRecord(
    getRecord(payload, "continuationContents"),
    "playlistVideoListContinuation",
  );
  if (legacyCont) {
    inspectAlertList(getArray(legacyCont, "alerts"));
  }

  const actions = [
    ...(getArray(payload, "onResponseReceivedActions") ?? []),
    ...(getArray(payload, "onResponseReceivedEndpoints") ?? []),
  ];
  for (const action of actions) {
    if (!isRecord(action)) continue;
    const directAlert =
      getRecord(action, "alertRenderer") ??
      getRecord(action, "alertWithButtonRenderer");
    if (directAlert) {
      inspectAlertRenderer(directAlert);
    }

    const popup = getRecord(getRecord(action, "openPopupAction"), "popup");
    const notification =
      getRecord(popup, "notificationActionRenderer") ??
      getRecord(popup, "toastRenderer");
    if (notification) {
      const text = readText(notification.responseText ?? notification.text);
      if (HIDDEN_UNAVAILABLE_PATTERNS.some((pattern) => pattern.test(text))) {
        throw playlistError("hidden_unavailable");
      }
      throw playlistError("alert_error");
    }
  }
}

export function extractPlaylistTitle(
  initialData: JsonRecord,
  fallbackId: string,
): string {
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

  const sidebarItems =
    getArray(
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
    const clean = sanitizeText(candidate, MAX_COURSE_TITLE_LENGTH);
    if (clean) return clean;
  }
  return fallbackId;
}

function lockupWatchPlaylistId(lockup: JsonRecord): string | undefined {
  const context = getRecord(getRecord(lockup, "rendererContext"), "commandContext");
  const endpoint = getRecord(getRecord(context, "onTap"), "innertubeCommand");
  const watch = getRecord(endpoint, "watchEndpoint");
  return typeof watch?.playlistId === "string" ? watch.playlistId : undefined;
}

function classifyLockupSection(
  itemSection: JsonRecord,
  rows: unknown[],
  expectedPlaylistId: string,
): "matching" | "unrelated" {
  if (
    typeof itemSection.targetId === "string" &&
    itemSection.targetId === expectedPlaylistId
  ) {
    return "matching";
  }

  // A card without a playback link can also be a recommendation. Only
  // count it as a lesson inside a section tied to the requested playlist.
  for (const row of rows) {
    const lockup = getRecord(row, "lockupViewModel");
    if (lockup && lockupWatchPlaylistId(lockup) === expectedPlaylistId) {
      return "matching";
    }
  }
  return "unrelated";
}

export function locateSelectedPlaylistList(
  initialData: JsonRecord,
  expectedPlaylistId: string,
): { selectedTab: JsonRecord; listRenderer: JsonRecord } {
  const browseResults = getRecord(
    getRecord(initialData, "contents"),
    "twoColumnBrowseResultsRenderer",
  );
  const tabs = getArray(browseResults, "tabs");
  if (!tabs || tabs.length === 0) {
    throw playlistError("missing_list", "Playlist browse tabs are missing.");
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
    throw playlistError("ambiguous_list", "Could not uniquely determine the selected playlist tab.");
  }

  const sectionContents = getArray(
    getRecord(getRecord(selectedTab, "content"), "sectionListRenderer"),
    "contents",
  );
  if (!sectionContents || sectionContents.length === 0) {
    throw playlistError("missing_list", "Selected playlist tab has no section contents.");
  }

  const exactMatches: JsonRecord[] = [];
  const untaggedLists: JsonRecord[] = [];
  let sawForeignVideoList = false;

  for (const section of sectionContents) {
    const itemSection = getRecord(section, "itemSectionRenderer");
    if (!itemSection) continue;
    const rows = getArray(itemSection, "contents") ?? [];

    if (rows.some((row) => getRecord(row, "lockupViewModel") !== undefined)) {
      if (classifyLockupSection(itemSection, rows, expectedPlaylistId) === "matching") {
        exactMatches.push({
          playlistId: expectedPlaylistId,
          ...(typeof itemSection.targetId === "string" && itemSection.targetId.trim()
            ? { targetId: itemSection.targetId }
            : {}),
          contents: rows,
        });
      }
      continue;
    }

    for (const content of rows) {
      const candidate = getRecord(content, "playlistVideoListRenderer");
      if (!candidate) continue;
      if (candidate.playlistId === expectedPlaylistId) {
        exactMatches.push(candidate);
      } else if (candidate.playlistId === undefined) {
        untaggedLists.push(candidate);
      } else {
        sawForeignVideoList = true;
      }
    }
  }

  if (exactMatches.length > 1) {
    throw playlistError("ambiguous_list");
  }
  if (exactMatches.length === 1) {
    if (untaggedLists.length > 0) {
      throw playlistError("ambiguous_list");
    }
    return { selectedTab, listRenderer: exactMatches[0] };
  }

  if (!sawForeignVideoList && untaggedLists.length === 1) {
    return { selectedTab, listRenderer: untaggedLists[0] };
  }

  if (untaggedLists.length > 1) {
    throw playlistError("ambiguous_list");
  }
  throw playlistError("missing_list");
}

export function verifyPagePlaylistIdentity(
  initialData: JsonRecord,
  selectedTab: JsonRecord,
  listRenderer: JsonRecord,
  expectedId: string,
): void {
  let confirmed = false;

  const checkId = (value: unknown): void => {
    if (value === undefined || value === null) return;
    if (typeof value !== "string" || value !== expectedId) {
      throw playlistError("identity_mismatch");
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
      (browseEndpoint.browseId !== `VL${expectedId}` &&
        browseEndpoint.browseId !== expectedId)
    ) {
      throw playlistError(
        "identity_mismatch",
        "Selected tab does not match the requested playlist.",
      );
    }
    confirmed = true;
  }

  const microformat = getRecord(
    getRecord(initialData, "microformat"),
    "microformatDataRenderer",
  );
  if (microformat && microformat.urlCanonical !== undefined) {
    if (typeof microformat.urlCanonical !== "string") {
      throw playlistError("identity_mismatch", "Invalid canonical URL in playlist metadata.");
    }
    // Some public pages label the canonical link HTTP. Compare the ID only.
    // Never fetch metadata-provided links or relax the input URL policy.
    const canonical = microformat.urlCanonical.replace(
      /^http:\/\/www\.youtube\.com\/playlist\?/,
      "https://www.youtube.com/playlist?",
    );
    let parsedCanonical;
    try {
      parsedCanonical = parseChannelInput(canonical);
    } catch {
      throw playlistError("identity_mismatch", "Canonical playlist URL is invalid.");
    }
    if (parsedCanonical.kind !== "channel_id" || parsedCanonical.channelId !== expectedId) {
      throw playlistError(
        "identity_mismatch",
        "Canonical playlist URL does not match the requested playlist.",
      );
    }
    confirmed = true;
  }

  const sidebarItems =
    getArray(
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
    throw playlistError(
      "identity_mismatch",
      "Unable to verify playlist identity on the returned page.",
    );
  }
}
