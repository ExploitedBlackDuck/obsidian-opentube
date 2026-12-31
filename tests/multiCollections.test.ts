import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import { HostRateLimiter } from "../src/network/rateLimiter";
import { ChannelResolver } from "../src/network/channelResolver";
import { MemoryVaultAdapter, NoteService } from "../src/services/noteService";
import { OpenMarksBridge } from "../src/services/openMarksBridge";
import { computeLibraryCounts, queryVideos } from "../src/services/queryService";
import { RefreshService } from "../src/services/refreshService";
import {
  exportLibraryJson,
  exportSubscriptionsOpml,
  importLibraryJson,
  importSubscriptionsOpml,
} from "../src/storage/importExport";
import { importPocketTube, previewPocketTube } from "../src/storage/pocketTube";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { ChannelSettingsModal } from "../src/ui/modals";
import { Setting } from "./__mocks__/obsidian";

const CH_PYTHON = "UC" + "p".repeat(22);
const CH_OTHER = "UC" + "q".repeat(22);

function vid(n: number): string {
  return `mcl${String(n).padStart(8, "0")}`;
}

function createPickerDom() {
  function makeEl(
    tag: string,
    opts?: { cls?: string; text?: string; type?: string; attr?: Record<string, string> },
  ): any {
    const cls = new Set((opts?.cls ?? "").split(/\s+/).filter(Boolean));
    const attrs = new Map(Object.entries(opts?.attr ?? {}));
    const listeners = new Map<string, Array<() => unknown>>();
    const el: any = {
      tagName: tag.toUpperCase(),
      cls,
      attrs,
      text: opts?.text ?? "",
      value: "",
      type: opts?.type ?? attrs.get("type") ?? "",
      checked: false,
      disabled: false,
      children: [] as any[],
      createEl(childTag: string, childOpts?: any) {
        const c = makeEl(childTag, childOpts);
        el.children.push(c);
        return c;
      },
      createDiv(divOpts?: any) {
        return el.createEl("div", divOpts);
      },
      createSpan(spanOpts?: any) {
        return el.createEl("span", spanOpts);
      },
      empty() {
        el.children = [];
        el.text = "";
      },
      setText(t: string) {
        el.text = t;
      },
      setAttribute(k: string, v: string) {
        attrs.set(k, v);
      },
      addClass(c: string) {
        for (const p of c.split(/\s+/).filter(Boolean)) cls.add(p);
      },
      removeClass(c: string) {
        for (const p of c.split(/\s+/).filter(Boolean)) cls.delete(p);
      },
      addEventListener(ev: string, fn: () => unknown) {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      trigger(ev: string) {
        for (const fn of listeners.get(ev) ?? []) fn();
      },
      click() {
        if (!el.disabled) el.trigger("click");
      },
      select() {},
      findAll(pred: (node: any) => boolean): any[] {
        const out: any[] = [];
        const walk = (n: any) => {
          if (pred(n)) out.push(n);
          for (const c of n.children) walk(c);
        };
        walk(el);
        return out;
      },
      findButton(label: string) {
        return el.findAll((n: any) => n.tagName === "BUTTON" && n.text === label)[0];
      },
    };
    return el;
  }
  return makeEl("div");
}

function ensureSettingMethods() {
  const proto = Setting.prototype as any;
  if (!proto.setClass) {
    proto.setClass = function () {
      return this;
    };
  }
  if (!proto.addText) {
    proto.addText = function (cb: (t: any) => void) {
      const el = this.settingEl?.createEl
        ? this.settingEl.createEl("input", { type: "text", attr: { "aria-label": this.name } })
        : { setAttribute() {}, addEventListener() {}, select() {} };
      let fn: ((v: string) => unknown) | undefined;
      el.addEventListener?.("input", () => fn?.(el.value));
      const comp = {
        inputEl: el,
        setPlaceholder() {
          return comp;
        },
        setValue(v: string) {
          el.value = v;
          return comp;
        },
        onChange(f: (v: string) => unknown) {
          fn = f;
          return comp;
        },
      };
      cb(comp);
      return this;
    };
  }
  if (!proto.addDropdown) {
    proto.addDropdown = function (cb: (d: any) => void) {
      const el = this.settingEl?.createEl
        ? this.settingEl.createEl("select", { attr: { "aria-label": this.name } })
        : null;
      let fn: ((v: string) => unknown) | undefined;
      el?.addEventListener?.("change", () => fn?.(el.value));
      const dd = {
        selectEl: el,
        addOption(value: string, text: string) {
          el?.createEl?.("option", { text, attr: { value } });
          return dd;
        },
        setValue(v: string) {
          if (el) el.value = v;
          return dd;
        },
        onChange(f: (v: string) => unknown) {
          fn = f;
          return dd;
        },
      };
      cb(dd);
      return this;
    };
  }
}

describe("Feature 2: Multiple Nested Collection Memberships per Channel", () => {
  it("migrates legacy collectionId, deduplicates parent counts/refreshes/notes/links/history, and preserves memberships across rename, delete, search, OPML/JSON backup, and repeated PocketTube imports", async () => {
    // 1. Legacy persisted JSON with single collectionId migrates seamlessly to collectionIds
    const legacyRaw = {
      schemaVersion: 1,
      collections: {
        col_eng: {
          id: "col_eng",
          name: "Engineering",
          parentId: null,
          sortOrder: 0,
          createdAt: "2026-01-01T00:00:00Z",
        },
        col_tech: {
          id: "col_tech",
          name: "Tech",
          parentId: "col_eng",
          sortOrder: 0,
          createdAt: "2026-01-01T00:00:00Z",
        },
        col_py: {
          id: "col_py",
          name: "Python",
          parentId: "col_eng",
          sortOrder: 1,
          createdAt: "2026-01-01T00:00:00Z",
        },
        col_hobby: {
          id: "col_hobby",
          name: "Hobbies",
          parentId: null,
          sortOrder: 1,
          createdAt: "2026-01-01T00:00:00Z",
        },
      },
      channels: {
        [CH_PYTHON]: {
          id: CH_PYTHON,
          title: "PySystems Weekly",
          url: `https://www.youtube.com/channel/${CH_PYTHON}`,
          feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${CH_PYTHON}`,
          excludeShorts: false,
          collectionId: "col_tech", // Legacy single-field assignment!
          addedAt: "2026-01-01T00:00:00Z",
          consecutiveFailures: 0,
        },
      },
      videos: {},
    };

    const adapter = new MemoryStorageAdapter(legacyRaw as any);
    const store = new OpenTubeStore(adapter);
    await store.load();

    assert.deepEqual(store.getChannelCollectionIds(CH_PYTHON), ["col_tech"]);
    assert.equal(store.getChannel(CH_PYTHON)?.collectionId, "col_tech");

    // 2. Add second & third memberships (sibling nested Engineering/Python + root Hobbies)
    await store.addChannelToCollection(CH_PYTHON, "col_py");
    await store.addChannelToCollection(CH_PYTHON, "col_hobby");
    assert.deepEqual(store.getChannelCollectionIds(CH_PYTHON), ["col_tech", "col_py", "col_hobby"]);
    assert.deepEqual(store.getChannelCollectionPaths(CH_PYTHON), [
      "Engineering/Tech",
      "Engineering/Python",
      "Hobbies",
    ]);

    // 3. One refresh produces ONE HTTP fetch, ONE video record, ONE watch history, ONE note, ONE bookmark, and DEDUPLICATED parent counts!
    await store.updateSettings({ dualFeed: false });
    let fetchCalls = 0;
    const xml = `<feed><yt:channelId>${CH_PYTHON}</yt:channelId><title>PySystems Weekly</title>
      <entry><yt:videoId>${vid(1)}</yt:videoId><title>AsyncIO Internals</title><published>2026-12-20T10:00:00Z</published></entry>
    </feed>`;
    const limiter = new HostRateLimiter({
      maxConcurrentRequests: 2,
      minHostRequestIntervalMs: 100,
      now: () => 1000,
      sleep: async () => {},
    });
    const refreshSvc = new RefreshService(
      store,
      {
        get: async (url) => {
          fetchCalls += 1;
          return { url, status: 200, headers: {}, text: xml };
        },
      },
      limiter,
    );

    const summary = await refreshSvc.refreshAll();
    assert.equal(fetchCalls, 1);
    assert.equal(summary.totalChannels, 1);
    assert.equal(summary.newVideosTotal, 1);
    assert.equal(store.listVideos().length, 1);

    // Parent collection "Engineering" contains BOTH "Tech" and "Python", yet counts vid(1) ONCE!
    const counts = computeLibraryCounts(store.getData());
    assert.equal(counts.newByCollection["col_tech"], 1);
    assert.equal(counts.newByCollection["col_py"], 1);
    assert.equal(counts.newByCollection["col_eng"], 1); // Deduplicated parent count!
    assert.equal(counts.newByCollection["col_hobby"], 1);
    assert.equal(counts.unwatchedByCollection["col_eng"], 1);

    // Querying parent collection "Engineering" returns vid(1) ONCE
    assert.equal(queryVideos(store.getData(), { collectionId: "col_eng" }).length, 1);
    assert.equal(queryVideos(store.getData(), { collectionId: "col_tech" }).length, 1);
    assert.equal(queryVideos(store.getData(), { collectionId: "col_py" }).length, 1);
    assert.equal(queryVideos(store.getData(), { collectionId: "col_hobby" }).length, 1);

    // Search matches all assigned collection names
    assert.equal(queryVideos(store.getData(), { search: "Python" }).length, 1);
    assert.equal(queryVideos(store.getData(), { search: "Hobbies" }).length, 1);
    assert.equal(queryVideos(store.getData(), { search: "Engineering" }).length, 1);

    // Single note & single OpenMarks bookmark shared across all collections
    const memVault = new MemoryVaultAdapter();
    const noteSvc = new NoteService(memVault);
    const openMarks = new OpenMarksBridge(memVault);
    const video = store.getVideo(vid(1))!;
    const colPaths = store.getChannelCollectionPaths(CH_PYTHON);
    const noteRes1 = await noteSvc.createOrUpdateVideoNote(
      video,
      store.getChannel(CH_PYTHON),
      colPaths,
      store.getSettings(),
      "First note",
    );
    await store.linkVideoNote(video.id, noteRes1.path);
    const noteRes2 = await noteSvc.createOrUpdateVideoNote(
      store.getVideo(vid(1))!,
      store.getChannel(CH_PYTHON),
      colPaths,
      store.getSettings(),
    );
    assert.equal(noteRes1.path, noteRes2.path);
    const noteMd = await memVault.read(noteRes1.path);
    assert.match(noteMd, /collections:\n  - "Engineering\/Tech"\n  - "Engineering\/Python"\n  - "Hobbies"/);

    const bm1 = await openMarks.saveVideo(video, colPaths, store.getSettings());
    const bm2 = await openMarks.saveVideo(video, colPaths, store.getSettings());
    assert.equal(bm1.status, "saved");
    assert.equal(bm2.status, "duplicate");

    // 4. Saved search on "col_py" works; removing JUST ONE membership ("col_hobby") keeps channel & other memberships!
    await store.saveSearch("Python Queue", {
      format: "all",
      sidebarSection: "all",
      channelId: null,
      collectionId: "col_py",
      status: "all",
      dateRange: "all",
      search: "",
      sortOrder: "newest",
    });
    await store.removeChannelFromCollection(CH_PYTHON, "col_hobby");
    assert.deepEqual(store.getChannelCollectionIds(CH_PYTHON), ["col_tech", "col_py"]);
    assert.equal(queryVideos(store.getData(), { collectionId: "col_hobby" }).length, 0);
    assert.equal(queryVideos(store.getData(), { collectionId: "col_py" }).length, 1);

    // 5. Rename collection & delete sub-collection ("col_py" re-parents to "col_eng" cleanly without duplicates)
    await store.renameCollection("col_tech", "Systems & Tech");
    assert.deepEqual(store.getChannelCollectionPaths(CH_PYTHON), [
      "Engineering/Systems & Tech",
      "Engineering/Python",
    ]);

    // Also add "col_eng" explicitly, then delete "col_py" (whose fallbackParent is "col_eng") -> deduplicated!
    await store.addChannelToCollection(CH_PYTHON, "col_eng");
    await store.deleteCollection("col_py");
    assert.deepEqual(store.getChannelCollectionIds(CH_PYTHON), ["col_tech", "col_eng"]);

    // 6. OPML 2.0 and JSON backup round-trip preserve all collection memberships
    const opml = exportSubscriptionsOpml(store.getData());
    const opmlStore = new OpenTubeStore(new MemoryStorageAdapter());
    await opmlStore.load();
    await importSubscriptionsOpml(opmlStore, opml);
    assert.deepEqual(opmlStore.getChannelCollectionPaths(CH_PYTHON).sort(), [
      "Engineering",
      "Engineering/Systems & Tech",
    ]);

    const jsonBackup = exportLibraryJson(store.getData());
    const jsonStore = new OpenTubeStore(new MemoryStorageAdapter());
    await jsonStore.load();
    await importLibraryJson(jsonStore, jsonBackup);
    assert.deepEqual(jsonStore.getChannelCollectionPaths(CH_PYTHON), [
      "Engineering/Systems & Tech",
      "Engineering",
    ]);

    // 7. PocketTube import preserves multiple nested group memberships & repeated imports stay idempotent
    const ptStore = new OpenTubeStore(new MemoryStorageAdapter());
    await ptStore.load();
    const ptPayload = JSON.stringify({
      ysc_settings: { sub_groups: { Science: { Physics: true, Optics: true } } },
      Physics: [CH_PYTHON, CH_OTHER],
      Optics: [CH_PYTHON],
      Creative: [CH_PYTHON],
      Science: [],
    });
    const plan1 = previewPocketTube(ptStore, ptPayload);
    await importPocketTube(ptStore, plan1);
    assert.deepEqual(ptStore.getChannelCollectionPaths(CH_PYTHON), [
      "Science/Physics",
      "Science/Optics",
      "Creative",
    ]);
    assert.deepEqual(ptStore.getChannelCollectionPaths(CH_OTHER), ["Science/Physics"]);

    // Repeated PocketTube import produces zero duplicates and keeps all 3 memberships
    const plan2 = previewPocketTube(ptStore, ptPayload);
    assert.equal(plan2.newChannels, 0);
    assert.equal(plan2.newCollections, 0);
    assert.equal(plan2.existing, 2);
    await importPocketTube(ptStore, plan2);
    assert.deepEqual(ptStore.getChannelCollectionPaths(CH_PYTHON), [
      "Science/Physics",
      "Science/Optics",
      "Creative",
    ]);
  });

  it("supports adding multiple collections and removing just one membership in ChannelSettingsModal", async () => {
    ensureSettingMethods();
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const eng = await store.createCollection("Engineering", null);
    const py = await store.createCollection("Python", eng.id);
    const rust = await store.createCollection("Rust", eng.id);
    const { channel } = await store.addChannel({
      id: CH_PYTHON,
      title: "Lang Lab",
      collectionIds: [py.id, rust.id],
    });

    const limiter = new HostRateLimiter({ maxConcurrentRequests: 1, minHostRequestIntervalMs: 100 });
    const http = { get: async () => ({ url: "", status: 200, headers: {}, text: "" }) };
    const modal = new ChannelSettingsModal(
      {} as App,
      store,
      new RefreshService(store, http, limiter),
      channel,
      new ChannelResolver(http, limiter),
      () => {},
    );
    const root = createPickerDom();
    (modal as any).contentEl = root;
    modal.onOpen();

    // Remove ONLY Engineering/Python chip via its remove button
    const removePyBtn = root.findAll(
      (n: any) =>
        n.tagName === "BUTTON" && n.attrs.get("aria-label") === "Remove from Engineering/Python",
    )[0]!;
    assert.ok(removePyBtn);
    removePyBtn.click();

    // Save only -> channel remains subscribed and stays in Engineering/Rust!
    root.findButton("Save only")!.click();
    await new Promise<void>((r) => setImmediate(r));
    assert.deepEqual(store.getChannelCollectionPaths(CH_PYTHON), ["Engineering/Rust"]);
  });
});
