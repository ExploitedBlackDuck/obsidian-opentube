import { isValidChannelId, parseChannelInput } from "../security/urlValidator";
import { sanitizeText } from "../security/sanitizer";
import { normalizePersistedData, OpenTubeStore } from "./store";

// Quoted titles can contain commas, doubled quotes and newlines.
export function* records(raw: string): Generator<string[]> {
  let row: string[] = [], value = "";
  let quoted = false, closed = false;
  const input = raw.trim().replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (input[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === "," || ch === "\n") {
      row.push(value.trim());
      value = "";
      closed = false;
      if (ch === "\n") {
        if (row.some(Boolean)) yield row;
        row = [];
      }
    } else if (closed) {
      if (!/\s/.test(ch)) throw new Error("Unexpected text after a quoted CSV field.");
    } else if (ch === '"') {
      if (value.trim()) throw new Error("Unexpected quote in CSV field.");
      quoted = true;
      value = "";
    } else value += ch;
  }
  if (quoted) throw new Error("Unclosed quote in CSV file.");
}

export function previewSubscriptionsCsv(store: OpenTubeStore, raw: string) {
  if (raw.length > 8_000_000) throw Error("Subscriptions CSV exceeds the parsing limit.");
  const rows = records(raw);
  const first = rows.next();
  if (first.done) throw new Error("The subscriptions CSV is empty.");
  const header = first.value.map(s => s.toLowerCase().replace(/[ _-]/g, ""));
  const idIndex = header.indexOf("channelid");
  const urlIndex = header.indexOf("channelurl");
  const titleIndex = header.indexOf("channeltitle");
  if (idIndex < 0 || urlIndex < 0 || titleIndex < 0) {
    throw new Error("Expected a subscriptions CSV with Channel Id, Channel Url and Channel Title columns.");
  }
  const channels = new Map<string, {id: string; title: string; excludeShorts: boolean}>();
  let duplicates = 0;
  const reasons = { columns: 0, ids: 0, urls: 0 };
  for (const row of rows) {
    const id = row[idIndex];
    if (row.length !== header.length) { reasons.columns++; continue; }
    if (!isValidChannelId(id)) { reasons.ids++; continue; }
    if (row[urlIndex]) {
      try {
        // Treat HTTP channel links as offline identifiers only. Never store or fetch the CSV URL.
        const link = row[urlIndex].replace(/^http:\/\/(?=(?:www\.)?youtube\.com\/channel\/)/i, "https://");
        const parsed = parseChannelInput(link);
        if (parsed.kind !== "channel_id" || parsed.channelId !== id) { reasons.urls++; continue; }
      } catch { reasons.urls++; continue; }
    }
    if (channels.has(id) || store.getChannel(id)) { duplicates++; continue; }
    channels.set(id, { id, title: sanitizeText(row[titleIndex], 160) || id,
      excludeShorts: store.getSettings().excludeShortsByDefault });
  }
  return { channels, duplicates, invalid: reasons.columns + reasons.ids + reasons.urls, reasons };
}

export async function importSubscriptionsCsv(store: OpenTubeStore, raw: string) {
  const { channels } = previewSubscriptionsCsv(store, raw);
  if (!channels.size) return 0;
  const incoming = normalizePersistedData({ channels: Object.fromEntries(channels) });
  return (await store.mergeImportedData(incoming)).channelsAdded;
}
