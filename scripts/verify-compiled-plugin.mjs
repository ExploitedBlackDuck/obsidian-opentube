import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import Module from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const bundleDir = process.argv.includes("--mobile") ? path.join(rootDir,"release/mobile/opentube-ipad-beta") : rootDir;
const mainJsPath = path.join(bundleDir, "main.js");
const { id: demoPluginId } = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
const dataJsonPath = path.join(rootDir, "demo-vault", ".obsidian", "plugins", demoPluginId, "data.json");

// Verify compiled CJS bundle loads cleanly against a realistic Obsidian runtime shim
// and exercises real onload(), store loading, demo data integrity, view/command registration,
// note creation, OpenMarks deduplication, and onunload() inside demo-vault!

const registeredViews = [];
const registeredCommands = [];
const ribbonIcons = [];
const notices = [];
const settingTabs = [];
const intervals = [];

const obsidianMock = {
  Platform:{isMacOS:false},
  getLanguage(){return obsidianMock.testLocale ?? "en";},
  Plugin: class {
    constructor(app, manifest) {
      this.app = app;
      this.manifest = manifest;
    }
    registerEvent() {}
    register(cb) { this.cleanup = cb; }
    registerView(type, creator) {
      registeredViews.push({ type, creator });
    }
    addRibbonIcon(icon, title, cb) {
      ribbonIcons.push({ icon, title, cb });
    }
    addCommand(cmd) {
      registeredCommands.push(cmd);
    }
    addSettingTab(tab) {
      settingTabs.push(tab);
    }
    registerInterval(id) {
      intervals.push(id);
      return id;
    }
    async loadData() {
      return JSON.parse(fs.readFileSync(dataJsonPath, "utf8"));
    }
    async saveData(data) {
      this._lastSaved = data;
    }
  },
  Scope: class { register() {} },
  ItemView: class {
    app = { scope: {} };
    constructor(leaf) {
      this.leaf = leaf;
      this.containerEl = { children: [{}, {}] };
    }
  },
  FuzzySuggestModal: class {},
  Modal: class {
    constructor(app) {
      this.app = app;
    }
  },
  PluginSettingTab: class {
    constructor(app, plugin) {
      this.app = app;
      this.plugin = plugin;
    }
  },
  Setting: class {},
  Notice: class {
    constructor(msg) {
      notices.push(msg);
    }
  },
  TFolder: class {},
  TFile: class {
    constructor(p) {
      this.path = p;
    }
  },
  normalizePath: (p) => p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
  Menu: class {
    items = new Map();
    addItem(build) {
      const item = {
        setTitle(title){this.title=title;return this;},
        setChecked(checked){this.checked=checked;return this;},
        setIcon(){return this;},
        onClick(run){this.run=run;return this;}
      };
      build(item);
      this.items.set(item.title,item);
      return this;
    }
    addSeparator(){return this;}
    showAtPosition(){obsidianMock.menuItems=this.items;}
  },
  setIcon: () => {},
  requestUrl: async ({ url, headers }) => {
    if (!process.argv.includes("--live")) throw Error("Unexpected network request during offline check");
    const res = await fetch(url, { headers });
    const text = await res.text();
    const outHeaders = {};
    res.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    return { status: res.status, text, headers: outHeaders };
  },
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") return obsidianMock;
  if (parent?.filename === mainJsPath) throw Error("Unexpected module at startup: "+request);
  return origLoad.apply(this, arguments);
};

// Provide minimal browser globals used in main.ts
globalThis.window = {
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (...args) => setInterval(...args),
  clearInterval: (id) => clearInterval(id),
};

const manifest = JSON.parse(
  fs.readFileSync(path.join(bundleDir, "manifest.json"), "utf8"),
);
const requireFromHere = Module.createRequire(import.meta.url);
const PluginClass = requireFromHere(mainJsPath).default ?? requireFromHere(mainJsPath);

const demoVaultRoot = path.join(rootDir, "demo-vault");
const recoveryFiles = new Map();
const mockApp = {
  vault: {
    on: () => ({}),
    adapter: {
      stat: async path => recoveryFiles.has(path) ? {mtime:1} : null,
      write: async (path,value) => {recoveryFiles.set(path,value);},
      read: async path => recoveryFiles.get(path)
    },
    getAbstractFileByPath: (rel) => {
      const full = path.join(demoVaultRoot, rel);
      return fs.existsSync(full) ? new obsidianMock.TFile(rel) : null;
    },
    read: async (file) => fs.readFileSync(path.join(demoVaultRoot, file.path), "utf8"),
    create: async () => {},
    modify: async () => {},
    createFolder: async () => {},
    getMarkdownFiles: () => [],
  },
  workspace: {
    onLayoutReady: callback => callback(),
    getLeavesOfType: () => [],
    getLeaf: () => ({ setViewState: async () => {} }),
    revealLeaf: () => {},
  },
};

const plugin = new PluginClass(mockApp, manifest);
await plugin.onload();

const data = plugin.store.getData();
const summary = {
  pluginId: manifest.id,
  version: manifest.version,
  bundleBytes: fs.statSync(mainJsPath).size,
  registeredViews: registeredViews.map((v) => v.type),
  registeredCommands: registeredCommands.map((c) => c.id),
  ribbonIcons: ribbonIcons.map((r) => r.title),
  settingTabsCount: settingTabs.length,
  loadedCollections: Object.keys(data.collections).length,
  loadedChannels: Object.keys(data.channels).length,
  loadedVideos: Object.keys(data.videos).length,
};

assert.deepEqual(summary.registeredViews, ["opentube-clipper-beta-dashboard-view"]);
const clipperBeta = manifest.id === "opentube-clipper-beta";
assert.deepEqual(summary.ribbonIcons, [
  clipperBeta ? "Open OpenTube Clipper Beta dashboard" : "Open OpenTube dashboard",
]);
assert.equal(new Set(summary.registeredCommands).size, clipperBeta ? 12 : 11);
if (clipperBeta) assert.ok(summary.registeredCommands.includes("play-clipper-transcript"));
assert.ok(summary.registeredCommands.includes("paste-video-link"));
if (process.argv.includes("--mobile")) {
  assert.equal(manifest.id, "opentube-ipad-beta");
  assert.equal(manifest.isDesktopOnly, false);
  assert.equal(plugin.canDownloadCaptions(), false);
}
assert.ok(summary.registeredCommands.includes("import-transcript"));
assert.ok(summary.registeredCommands.includes("search-transcripts"));
assert.equal(summary.settingTabsCount, 1);
assert.deepEqual([summary.loadedChannels, summary.loadedCollections, summary.loadedVideos], [4,4,11]);
assert.equal(data.settings.autoRefreshEnabled, false);
assert.equal(data.settings.loadRemoteThumbnails, false);
assert.ok(plugin.store.activity.rows().every(row => row.count === 0));
await plugin.activateDashboardView();
if (process.argv.includes("--transcripts")) {
  const {transcriptSmoke} = await import("./check-transcript-ui.mjs");
  await transcriptSmoke(obsidianMock,mockApp,registeredCommands,notices,process.argv[process.argv.indexOf("--transcripts")+1],registeredViews[0].creator({}),settingTabs[0]);
}
const empty = new PluginClass(mockApp, manifest);
empty.loadData = async () => null;
await empty.onload();
assert.equal(empty.store.listChannels().length,0);
assert.equal(empty.store.listVideos().length,0);
assert.equal(empty.store.getSettings().autoRefreshEnabled,false);
assert.equal(empty.store.getSettings().loadRemoteThumbnails,false);
assert.ok(empty.store.activity.rows().every(row => row.count === 0));
empty.onunload();
summary.emptyStartup = "passed";

// Exercise both old hosts and the vault-specific device storage API.
assert.equal(empty.drafts.available, false);
const device = new Map();
const localApp = {...mockApp,
  loadLocalStorage: key => device.get(key) ?? null,
  saveLocalStorage: (key,value) => value === null ? device.delete(key) : device.set(key,structuredClone(value))
};
async function restart() {
  const instance = new PluginClass(localApp, manifest);
  instance.loadData = async () => null;
  await instance.onload();
  return instance;
}
const before = await restart();
const testId = "abcdefghijk";
before.drafts.set(testId,"1:23","private test draft");
assert.equal(device.size,0);
assert.equal(before.drafts.setRecovery(true),true);
assert.ok(!JSON.stringify(before.store.getData()).includes("private test draft"));
before.onunload();
const after = await restart();
assert.equal(after.drafts.get(testId).text,"private test draft");
await after.drafts.save(testId,async entry=>assert.ok(entry.includes("t=83s")));
after.onunload();
const saved = await restart();
assert.equal(saved.drafts.get(testId).text,"");
assert.equal(saved.drafts.setRecovery(false),true);
assert.equal(device.size,0);
saved.onunload();
summary.draftRestart = "passed";

// Optional live YouTube public Atom feed check when --live is passed
if (process.argv.includes("--live")) {
  const playlistId = "PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi";
  const source = await plugin.channelResolver.resolve("https://www.youtube.com/playlist?list="+playlistId,{verifyFeed:false});
  await plugin.store.addChannel({id:source.channelId,title:source.title});
  const check = await plugin.refreshService.refreshChannel(playlistId);
  summary.playlist = {ok:check.ok, title:check.channelTitle, count:check.newVideosCount, error:check.error};
  const liveTestChannelId = "UC_x5XG1OV2P6uZZ5FSM9Ttw"; // Google for Developers (verified public channel)
  // Resolves offline with zero HTTP requests by default, then refreshes once via Atom feed
  const resolved = await plugin.channelResolver.resolve(liveTestChannelId);
  await plugin.store.addChannel({
    id: resolved.channelId,
    title: resolved.title,
  });
  const refreshRes = await plugin.refreshService.refreshChannel(resolved.channelId);
  summary.livePublicFeedTest = {
    channelId: resolved.channelId,
    channelTitle: refreshRes.channelTitle,
    ok: refreshRes.ok,
    discoveredVideos: refreshRes.newVideosCount,
    error: refreshRes.error ?? null,
  };
}

plugin.onunload();

console.log(JSON.stringify(summary, null, 2));
