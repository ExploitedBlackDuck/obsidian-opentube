import { it } from "node:test";
import assert from "node:assert/strict";
import { type App, TFile, TFolder, type Setting } from "obsidian";
import { ObsidianVaultAdapter } from "../src/services/noteService";
import { OpenTubeSettingTab } from "../src/ui/settingsTab";
import type OpenTubePlugin from "../src/main";
import { OpenTubeStore, MemoryStorageAdapter } from "../src/storage/store";

it("lists only Markdown descendants of the chosen folder without a vault scan", async () => {
  const file = (path: string) => Object.assign(Object.create(TFile.prototype) as TFile, {path, extension:path.split(".").pop()});
  const folder = (...children: (TFile | TFolder)[]) => Object.assign(Object.create(TFolder.prototype) as TFolder, {children});
  const root = folder(file("Marks/z.md"), folder(file("Marks/a/n.MD"), file("Marks/a/ignore.txt")));
  const vault = {getAbstractFileByPath: (path:string) => path === "Marks" ? root : null};
  const adapter = new ObsidianVaultAdapter({vault} as unknown as App);
  assert.deepEqual(await adapter.listMarkdownFiles("Marks"), ["Marks/a/n.MD","Marks/z.md"]);
  assert.deepEqual(await adapter.listMarkdownFiles("Missing"), []);
  assert.deepEqual(await adapter.listMarkdownFiles(""), []);
});

it("settings renderers discard the chainable Setting return value", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const tab = new OpenTubeSettingTab({} as App, {store, drafts:{available:true}} as unknown as OpenTubePlugin);
  Object.assign(tab, {containerEl:{addClass(){}}});
  const chain = new Proxy({} as Setting, {get: () => () => chain});
  const rows = tab.getSettingDefinitions().flatMap(row => "items" in row ? row.items : [row]);
  assert.ok(rows.length >= 30);
  for (const row of rows) assert.equal(row.render(chain), undefined, row.name);
});
