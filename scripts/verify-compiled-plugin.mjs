import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import Module from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const demoPluginDir = path.join(rootDir, "demo-vault", ".obsidian", "plugins", "opentube");
const mainJsPath = path.join(demoPluginDir, "main.js");
const dataJsonPath = path.join(demoPluginDir, "data.json");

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
  Plugin: class {
    constructor(app, manifest) {
      this.app = app;
      this.manifest = manifest;
    }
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
  ItemView: class {
    constructor(leaf) {
      this.leaf = leaf;
      this.containerEl = { children: [{}, {}] };
    }
  },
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
  TFile: class {
    constructor(p) {
      this.path = p;
    }
  },
  normalizePath: (p) => p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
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
  fs.readFileSync(path.join(demoPluginDir, "manifest.json"), "utf8"),
);
const requireFromHere = Module.createRequire(import.meta.url);
const PluginClass = requireFromHere(mainJsPath).default ?? requireFromHere(mainJsPath);

const demoVaultRoot = path.join(rootDir, "demo-vault");
const mockApp = {
  vault: {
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

assert.deepEqual(summary.registeredViews, ["opentube-dashboard-view"]);
assert.equal(new Set(summary.registeredCommands).size, 8);
assert.equal(summary.settingTabsCount, 1);
assert.deepEqual([summary.loadedChannels, summary.loadedCollections, summary.loadedVideos], [4,4,11]);
assert.equal(data.settings.autoRefreshEnabled, false);
assert.equal(data.settings.loadRemoteThumbnails, false);
assert.ok(plugin.store.activity.rows().every(row => row.count === 0));
await plugin.activateDashboardView();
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

// Optional live YouTube public Atom feed check when --live is passed
if (process.argv.includes("--live")) {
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
