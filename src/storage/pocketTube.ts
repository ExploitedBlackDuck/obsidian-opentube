import { sanitizeText } from "../security/sanitizer";
import { isValidChannelId } from "../security/urlValidator";
import type { Collection } from "../types/models";
import { generateId, normalizePersistedData, OpenTubeStore } from "./store";

export const pocketLimit = 8_000_000;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Experimental Subscription Manager JSON. Read only named lists of UC IDs
// and hierarchy edges. Never carry browser settings or URLs into the vault.
export function previewPocketTube(store: OpenTubeStore, raw: string) {
  if (raw.length > pocketLimit) throw Error("PocketTube file too large");
  const data: unknown = JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (!record(data) || !record(data.ysc_settings)) throw Error("Expected PocketTube settings");
  const tree = data.ysc_settings.sub_groups ?? {};
  if (!record(tree)) throw Error("Invalid subgroup map");
  const groups = new Map<string, unknown[]>();
  let references = 0;
  for (const [name,list] of Object.entries(data)) {
    if (name.startsWith("ysc_") || !Array.isArray(list)) continue;
    references += list.length;
    if (groups.size >= 500 || references > 50000 || name.length > 100 || !name.trim())
      throw Error("Unsupported group size or name");
    groups.set(name,list);
  }
  const parents = new Map<string,string>();
  for (const [parent,children] of Object.entries(tree)) {
    if (!record(children) || !groups.has(parent)) throw Error("Unknown parent");
    for (const child of Object.keys(children)) {
      if (!groups.has(child) || parents.has(child)) throw Error("Ambiguous subgroup");
      parents.set(child,parent);
    }
  }

  const current = new Map<string,string>();
  const pathKey = (parent:string|null,name:string) => JSON.stringify([parent,name.toLowerCase()]);
  for (const c of store.listCollections()) current.set(pathKey(c.parentId,c.name),c.id);
  const folders = new Map<string,Collection>();
  const mapped = new Map<string,string>();
  const paths = new Set<string>();
  let newCollections = 0;
  function resolve(group:string, depth=1):string {
    if (depth > 32) throw Error("Circular or too deeply nested groups");
    const parent = parents.get(group);
    const parentId = parent === undefined ? null : resolve(parent,depth+1);
    const known = mapped.get(group);
    if (known) return known;
    const name = sanitizeText(group,100);
    const key = pathKey(parentId,name);
    if (!name || sanitizeText(name,100)!==name || paths.has(key)) throw Error("Ambiguous group names");
    paths.add(key);
    const existing = current.get(key);
    const id = existing ?? generateId("col");
    if (!existing) newCollections++;
    folders.set(id,{id,name,parentId,sortOrder:folders.size,createdAt:new Date().toISOString(),collapsed:false});
    mapped.set(group,id);
    return id;
  }

  const channels = new Map<
    string,
    {
      id: string;
      title: string;
      collectionId: string;
      collectionIds: string[];
      excludeShorts: boolean;
    }
  >();
  const seen = new Set<string>();
  const excludeShorts = store.getSettings().excludeShortsByDefault;
  let skipped=0, repeated=0, existing=0;
  for (const [name,list] of groups) {
    const collectionId = resolve(name);
    for (const id of list) {
      if (typeof id !== "string" || id !== id.trim() || !isValidChannelId(id)) {skipped++;continue;}
      if (seen.has(id)) {
        repeated++;
        const entry = channels.get(id);
        if (entry && !entry.collectionIds.includes(collectionId)) {
          entry.collectionIds.push(collectionId);
        }
        continue;
      }
      seen.add(id);
      if (store.getChannel(id)) {existing++;continue;}
      channels.set(id,{
        id,
        title:id,
        collectionId,
        collectionIds:[collectionId],
        excludeShorts,
      });
    }
  }
  if (!seen.size) throw Error("No supported channel IDs");
  const incoming = normalizePersistedData({
    collections:Object.fromEntries(folders),channels:Object.fromEntries(channels)
  });
  return {incoming, newCollections, newChannels:channels.size, existing, repeated, skipped};
}

export async function importPocketTube(store:OpenTubeStore, plan:ReturnType<typeof previewPocketTube>) {
  if (!plan.newChannels && !plan.newCollections) return {channelsAdded:0,collectionsAdded:0};
  return store.mergeImportedData(plan.incoming,{keepExistingCollections:true});
}
