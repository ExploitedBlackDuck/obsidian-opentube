import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import { Notice, __setTestLanguage } from "./__mocks__/obsidian";
import { HostRateLimiter } from "../src/network/rateLimiter";
import { courseProgress } from "../src/services/courses";
import { computeLibraryCounts, queryVideos } from "../src/services/queryService";
import { RefreshService } from "../src/services/refreshService";
import {
  evaluateVideoVisibility,
  parseFilterTerms,
  previewChannelFilter,
} from "../src/services/videoFilter";
import {
  exportLibraryJson,
  importLibraryJson,
  importSubscriptionsOpml,
  reviewBackup,
  StaleBackupPreview,
} from "../src/storage/importExport";
import { importPocketTube, previewPocketTube } from "../src/storage/pocketTube";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { ChannelResolver } from "../src/network/channelResolver";
import { DashboardController } from "../src/ui/dashboardController";
import { ChannelSettingsModal, ImportExportModal } from "../src/ui/modals";

const CH_ART = "UC" + "a".repeat(22);
const PL_COURSE = "PL" + "c".repeat(32);

function vid(n: number): string {
  return `flt${String(n).padStart(8, "0")}`;
}

function createModalDom() {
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
      inputEl: null as any,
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
      fullText(): string {
        return [el.text, ...el.children.map((c: any) => c.fullText())].filter(Boolean).join(" ");
      },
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

// Extend mock Setting with addText & addDropdown in tests using ChannelSettingsModal
import { Setting } from "./__mocks__/obsidian";
function patchSettingForInputTests() {
  const proto = Setting.prototype as any;
  if (proto.__extendedForFilterTests) return;
  proto.__extendedForFilterTests = true;
  proto.setClass = function () {
    return this;
  };
  proto.setHeading = function () {
    return this;
  };
  proto.addText = function (cb: (text: any) => void) {
    const el = this.settingEl?.createEl
      ? this.settingEl.createEl("input", { type: "text", attr: { "aria-label": this.name } })
      : { setAttribute() {}, addEventListener() {}, focus() {}, select() {} };
    let onChangeFn: ((v: string) => unknown) | undefined;
    el.addEventListener?.("input", () => onChangeFn?.(el.value));
    const comp = {
      inputEl: el,
      setPlaceholder(p: string) {
        el.setAttribute?.("placeholder", p);
        return comp;
      },
      setValue(v: string) {
        el.value = v;
        return comp;
      },
      onChange(fn: (v: string) => unknown) {
        onChangeFn = fn;
        return comp;
      },
    };
    cb(comp);
    return this;
  };
  proto.addDropdown = function (cb: (dd: any) => void) {
    const el = this.settingEl?.createEl
      ? this.settingEl.createEl("select", { attr: { "aria-label": this.name } })
      : null;
    let onChangeFn: ((v: string) => unknown) | undefined;
    el?.addEventListener?.("change", () => onChangeFn?.(el.value));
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
      onChange(fn: (v: string) => unknown) {
        onChangeFn = fn;
        return dd;
      },
    };
    cb(dd);
    return this;
  };
}

async function flushTurn(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise<void>((r) => setImmediate(r));
  }
}

describe("Feature 1: Selective Per-Channel Video Filtering & Overrides", () => {
  it("applies case-insensitive include-any and exclude title terms where exclusions win, while protecting notes, watch history, courses, and saved items", async () => {
    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();
    await store.addChannel({ id: CH_ART, title: "Digital Art Studio" });

    const now = "2026-12-20T12:00:00.000Z";
    await store.mergeFeedEntries(
      CH_ART,
      [
        {
          videoId: vid(1),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Watercolor Perspective TUTORIAL for Beginners",
          url: `https://www.youtube.com/watch?v=${vid(1)}`,
          description: "",
          publishedAt: "2026-12-20T10:00:00.000Z",
        },
        {
          videoId: vid(2),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Drawing Tablet Review & Tutorial Breakdown", // Matches BOTH include and exclude -> exclusion MUST win!
          url: `https://www.youtube.com/watch?v=${vid(2)}`,
          description: "",
          publishedAt: "2026-12-20T09:00:00.000Z",
        },
        {
          videoId: vid(3),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "My Studio Desk Tour 2027", // Matches neither -> hidden when includeTerms is non-empty
          url: `https://www.youtube.com/watch?v=${vid(3)}`,
          description: "",
          publishedAt: "2026-12-20T08:00:00.000Z",
        },
        {
          videoId: vid(4),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Pen Display Review (With My Study Notes)", // Protected by notePath!
          url: `https://www.youtube.com/watch?v=${vid(4)}`,
          description: "",
          publishedAt: "2026-12-20T07:00:00.000Z",
        },
        {
          videoId: vid(5),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Brush Pack Review (Already Watched)", // Protected by watched history!
          url: `https://www.youtube.com/watch?v=${vid(5)}`,
          description: "",
          publishedAt: "2026-12-20T06:00:00.000Z",
        },
        {
          videoId: vid(6),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Monitor Review (Watch Later)", // Protected by Watch Later!
          url: `https://www.youtube.com/watch?v=${vid(6)}`,
          description: "",
          publishedAt: "2026-12-20T05:00:00.000Z",
        },
        {
          videoId: vid(7),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Color Theory Gear Review (In Course)", // Protected by Course membership!
          url: `https://www.youtube.com/watch?v=${vid(7)}`,
          description: "",
          publishedAt: "2026-12-20T04:00:00.000Z",
        },
        {
          videoId: vid(8),
          channelId: CH_ART,
          channelTitle: "Digital Art Studio",
          title: "Anatomy Sketching LESSON", // Matches second include term ("lesson")
          url: `https://www.youtube.com/watch?v=${vid(8)}`,
          description: "",
          publishedAt: "2026-12-20T03:00:00.000Z",
        },
      ],
      now,
    );

    await store.linkVideoNote(vid(4), "Notes/Pen-Display.md");
    await store.setVideoStatus(vid(5), "watched");
    await store.toggleWatchLater(vid(6), true);
    await store.importCourse({
      id: PL_COURSE,
      title: "Foundations Course",
      entries: [{ id: vid(7), title: "Color Lesson" }],
    });

    assert.deepEqual(parseFilterTerms(" tutorial, Lesson \n TUTORIAL , "), ["tutorial", "Lesson"]);

    const preview = previewChannelFilter(store.getData(), CH_ART, {
      includeTerms: ["tutorial", "lesson"],
      excludeTerms: ["REVIEW"],
    });
    assert.equal(preview.total, 8);
    assert.equal(preview.hidden, 2); // vid(2) excluded, vid(3) not_included
    assert.equal(preview.visible, 6);
    assert.equal(preview.protectedKept, 4); // vid(4), vid(5), vid(6), vid(7)
    assert.deepEqual(
      preview.hiddenVideos.map((v) => v.id),
      [vid(2), vid(3)],
    );

    await store.updateChannel(CH_ART, {
      includeTerms: ["tutorial", "lesson"],
      excludeTerms: ["review"],
    });

    const visibleIds = queryVideos(store.getData(), { sidebarSection: "all" }).map((v) => v.id);
    assert.deepEqual(visibleIds, [vid(1), vid(4), vid(5), vid(6), vid(7), vid(8)]);

    const hiddenIds = queryVideos(store.getData(), { status: "hidden" }).map((v) => v.id);
    assert.deepEqual(hiddenIds, [vid(2), vid(3)]);

    // Shortcut "hidden" on DashboardController views hidden items cleanly
    const controller = new DashboardController();
    controller.openShortcut("hidden");
    assert.deepEqual(
      queryVideos(store.getData(), controller.toVideoQuery()).map((v) => v.id),
      [vid(2), vid(3)],
    );

    const counts = computeLibraryCounts(store.getData());
    assert.equal(counts.all, 6);
    assert.equal(counts.hiddenTotal, 2);
    assert.equal(counts.hiddenByChannel?.[CH_ART], 2);

    // Course progress is completely unaffected by channel filters or overrides
    const progBefore = courseProgress(
      store.listCourses()[0]!,
      (id) => store.getVideo(id)?.watchStatus === "watched",
    );
    assert.equal(progBefore.total, 1);

    // Reversible individual Keep / Hide / reset overrides
    await store.setVideoFilterOverride(vid(2), "keep"); // Override exclusion -> visible!
    await store.setVideoFilterOverride(vid(1), "hide"); // Explicitly hide a tutorial -> hidden!
    assert.equal(evaluateVideoVisibility(store.getVideo(vid(2))!, store.getData()).reason, "manual_keep");
    assert.equal(evaluateVideoVisibility(store.getVideo(vid(1))!, store.getData()).reason, "manual_hide");

    assert.deepEqual(
      queryVideos(store.getData(), { status: "hidden" }).map((v) => v.id),
      [vid(1), vid(3)],
    );
    assert.equal(
      queryVideos(store.getData(), { sidebarSection: "all" }).some((v) => v.id === vid(2)),
      true,
    );

    // Resetting override restores automatic channel filter behavior
    await store.setVideoFilterOverride(vid(1), null);
    assert.equal(store.getVideo(vid(1))?.filterOverride, undefined);
    assert.equal(
      queryVideos(store.getData(), { sidebarSection: "all" }).some((v) => v.id === vid(1)),
      true,
    );

    // Subsequent feed refresh keeps hidden videos hidden, keeps Keep override visible, and omits hidden new items from notification count
    const limiter = new HostRateLimiter({
      maxConcurrentRequests: 1,
      minHostRequestIntervalMs: 100,
      now: () => 1000,
      sleep: async () => {},
    });
    const feedXml = `<feed><yt:channelId>${CH_ART}</yt:channelId><title>Digital Art Studio</title>
      <entry><yt:videoId>${vid(2)}</yt:videoId><title>Drawing Tablet Review &amp; Tutorial Breakdown</title></entry>
      <entry><yt:videoId>${vid(3)}</yt:videoId><title>My Studio Desk Tour 2027</title></entry>
      <entry><yt:videoId>${vid(9)}</yt:videoId><title>New Camera Review 2027</title></entry>
      <entry><yt:videoId>${vid(10)}</yt:videoId><title>Lighting Tutorial Part 2</title></entry>
    </feed>`;
    await store.updateSettings({ dualFeed: false });
    const refreshSvc = new RefreshService(
      store,
      { get: async (url) => ({ url, status: 200, headers: {}, text: feedXml }) },
      limiter,
    );
    const refreshRes = await refreshSvc.refreshChannel(CH_ART);
    assert.equal(refreshRes.ok, true);
    // Only vid(10) is counted as a visible new upload; vid(9) was saved as hidden!
    assert.equal(refreshRes.newVideosCount, 1);
    assert.ok(store.getVideo(vid(9)));
    assert.deepEqual(
      queryVideos(store.getData(), { status: "hidden" }).map((v) => v.id).sort(),
      [vid(3), vid(9)].sort(),
    );
    assert.equal(store.getVideo(vid(2))?.filterOverride, "keep");

    // Reload persistence
    const reloaded = new OpenTubeStore(adapter);
    await reloaded.load();
    assert.deepEqual(reloaded.getChannel(CH_ART)?.includeTerms, ["tutorial", "lesson"]);
    assert.deepEqual(reloaded.getChannel(CH_ART)?.excludeTerms, ["review"]);
    assert.equal(reloaded.getVideo(vid(2))?.filterOverride, "keep");
    assert.deepEqual(
      queryVideos(reloaded.getData(), { status: "hidden" }).map((v) => v.id).sort(),
      [vid(3), vid(9)].sort(),
    );

    // JSON backup round-trip + conflict/stale detection on filterOverride
    const rawBackup = exportLibraryJson(reloaded.getData());
    const restoredStore = new OpenTubeStore(new MemoryStorageAdapter());
    await restoredStore.load();
    await importLibraryJson(restoredStore, rawBackup);
    assert.deepEqual(restoredStore.getChannel(CH_ART)?.includeTerms, ["tutorial", "lesson"]);
    assert.deepEqual(restoredStore.getChannel(CH_ART)?.excludeTerms, ["review"]);
    assert.equal(restoredStore.getVideo(vid(2))?.filterOverride, "keep");

    // Local override change creates a status/override conflict & stale preview check
    await restoredStore.setVideoFilterOverride(vid(2), "hide");
    const rev = reviewBackup(restoredStore, rawBackup);
    assert.equal(rev.counts.conflicts, 1);
    await restoredStore.setVideoFilterOverride(vid(3), "keep");
    await assert.rejects(
      () =>
        importLibraryJson(restoredStore, rawBackup, {
          overwriteExistingStatus: true,
          validatePreview: rev.validate,
        }),
      StaleBackupPreview,
    );

    const freshRev = reviewBackup(restoredStore, rawBackup);
    await importLibraryJson(restoredStore, rawBackup, {
      overwriteExistingStatus: true,
      validatePreview: freshRev.validate,
    });
    assert.equal(restoredStore.getVideo(vid(2))?.filterOverride, "keep");
    assert.equal(restoredStore.getVideo(vid(3))?.filterOverride, undefined);

    // Removing channel filter rules reveals all auto-hidden videos without losing any records
    await restoredStore.updateChannel(CH_ART, { includeTerms: [], excludeTerms: [] });
    assert.equal(queryVideos(restoredStore.getData(), { status: "hidden" }).length, 0);
    assert.equal(queryVideos(restoredStore.getData(), { sidebarSection: "all" }).length, 10);
  });

  it("requires preview before saving edited title filters in ChannelSettingsModal", async () => {
    patchSettingForInputTests();
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const { channel } = await store.addChannel({ id: CH_ART, title: "Art Lab" });
    await store.mergeFeedEntries(
      CH_ART,
      [
        {
          videoId: vid(1),
          channelId: CH_ART,
          channelTitle: "Art Lab",
          title: "Brush Tutorial",
          url: `https://www.youtube.com/watch?v=${vid(1)}`,
          description: "",
          publishedAt: "2026-12-20T10:00:00.000Z",
        },
        {
          videoId: vid(2),
          channelId: CH_ART,
          channelTitle: "Art Lab",
          title: "Tablet Review",
          url: `https://www.youtube.com/watch?v=${vid(2)}`,
          description: "",
          publishedAt: "2026-12-20T09:00:00.000Z",
        },
      ],
      "2026-12-20T12:00:00.000Z",
    );

    const limiter = new HostRateLimiter({ maxConcurrentRequests: 1, minHostRequestIntervalMs: 100 });
    const http = { get: async () => ({ url: "", status: 200, headers: {}, text: "" }) };
    const resolver = new ChannelResolver(http, limiter);
    const refreshSvc = new RefreshService(store, http, limiter);

    const root = createModalDom();
    const modal = new ChannelSettingsModal(
      {} as App,
      store,
      refreshSvc,
      channel,
      resolver,
      () => {},
    );
    let closed = false;
    modal.close = () => {
      closed = true;
    };
    (modal as any).contentEl = root;
    Notice.messages.length = 0;
    modal.onOpen();

    const includeInput = root.findAll(
      (n: any) => n.attrs.get("aria-label") === "Include title terms (match any)",
    )[0]!;
    const excludeInput = root.findAll(
      (n: any) => n.attrs.get("aria-label") === "Exclude title terms (exclusions win)",
    )[0]!;

    includeInput.value = "tutorial";
    includeInput.trigger("input");
    excludeInput.value = "review";
    excludeInput.trigger("input");

    // 1st click on "Save only" without previewing shows preview & blocks immediate save!
    root.findButton("Save only")!.click();
    await flushTurn();
    assert.equal(closed, false);
    assert.equal(store.getChannel(CH_ART)?.includeTerms, undefined);
    const previewBox = root.findAll((n: any) => n.cls.has("ot-filter-preview"))[0]!;
    assert.match(previewBox.text, /Saved videos: 2 · Visible: 1 · Hidden: 1/);
    assert.match(previewBox.text, /Tablet Review/);

    // 2nd click on "Save only" after preview applies and closes
    root.findButton("Save only")!.click();
    await flushTurn();
    assert.equal(closed, true);
    assert.deepEqual(store.getChannel(CH_ART)?.includeTerms, ["tutorial"]);
    assert.deepEqual(store.getChannel(CH_ART)?.excludeTerms, ["review"]);
  });

  it("uses the exact same visibility algorithm in previewChannelFilter as saved visibility across primary channels and multiple playlists", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const PL_ONE = "PL" + "1".repeat(32);
    const PL_TWO = "PL" + "2".repeat(32);
    const PL_THREE = "PL" + "3".repeat(32);
    const UNSUB_CH = "UC" + "u".repeat(22);

    // Case 1: Video belongs to BOTH subscribed primary channel CH_ART (which permits "Review") AND followed playlist PL_ONE
    await store.addChannel({ id: CH_ART, title: "Art Lab" });
    await store.addChannel({ id: PL_ONE, title: "Curated Playlist 1" });
    await store.mergeFeedEntries(
      CH_ART,
      [
        {
          videoId: vid(20),
          channelId: CH_ART,
          channelTitle: "Art Lab",
          title: "Studio Monitor Review",
          url: `https://www.youtube.com/watch?v=${vid(20)}`,
          description: "",
          publishedAt: "2026-12-21T10:00:00.000Z",
        },
      ],
      "2026-12-21T12:00:00Z",
    );
    await store.mergeFeedEntries(
      PL_ONE,
      [
        {
          videoId: vid(20),
          channelId: CH_ART,
          channelTitle: "Art Lab",
          title: "Studio Monitor Review",
          url: `https://www.youtube.com/watch?v=${vid(20)}`,
          description: "",
          publishedAt: "2026-12-21T10:00:00.000Z",
        },
      ],
      "2026-12-21T12:05:00Z",
    );
    assert.deepEqual(store.getVideo(vid(20))?.playlistIds, [PL_ONE]);

    // Playlist draft excludes "Review", while subscribed primary channel CH_ART permits it:
    // Preview on PL_ONE must report visible (hidden: 0) — identical to saving PL_ONE's filter!
    const plPreviewWhenPrimaryPermits = previewChannelFilter(store.getData(), PL_ONE, {
      excludeTerms: ["Review"],
    });
    assert.equal(plPreviewWhenPrimaryPermits.total, 1);
    assert.equal(plPreviewWhenPrimaryPermits.visible, 1);
    assert.equal(plPreviewWhenPrimaryPermits.hidden, 0);

    await store.updateChannel(PL_ONE, { excludeTerms: ["Review"] });
    const savedVis1 = evaluateVideoVisibility(store.getVideo(vid(20))!, store.getData());
    assert.equal(savedVis1.hidden, false);

    // Conversely, previewing excludeTerms: ["Review"] on the primary channel CH_ART hides vid(20), matching saved visibility!
    const chPreviewExclude = previewChannelFilter(store.getData(), CH_ART, {
      excludeTerms: ["Review"],
    });
    assert.equal(chPreviewExclude.hidden, 1);
    await store.updateChannel(CH_ART, { excludeTerms: ["Review"] });
    assert.equal(evaluateVideoVisibility(store.getVideo(vid(20))!, store.getData()).hidden, true);

    // While primary channel excludes "Review", previewing permissive rules on PL_ONE still matches saved visibility (hidden: 1)!
    const plPreviewWhenPrimaryHides = previewChannelFilter(store.getData(), PL_ONE, {
      includeTerms: ["Review"],
      excludeTerms: [],
    });
    assert.equal(plPreviewWhenPrimaryHides.hidden, 1);

    // Case 2: Video from unsubscribed channel appears on three followed playlists (PL_ONE, PL_TWO, PL_THREE)
    await store.addChannel({ id: PL_TWO, title: "Curated Playlist 2" });
    await store.addChannel({ id: PL_THREE, title: "Curated Playlist 3", includeTerms: ["Lecture"] });
    for (const pid of [PL_ONE, PL_TWO, PL_THREE]) {
      await store.mergeFeedEntries(
        pid,
        [
          {
            videoId: vid(21),
            channelId: UNSUB_CH,
            channelTitle: "Guest Creator",
            title: "Camera Lens Review",
            url: `https://www.youtube.com/watch?v=${vid(21)}`,
            description: "",
            publishedAt: "2026-12-22T10:00:00.000Z",
          },
        ],
        "2026-12-22T12:00:00Z",
      );
    }

    // PL_TWO currently permits "Camera Lens Review", so previewing excludeTerms: ["Review"] on PL_ONE keeps vid(21) visible!
    await store.updateChannel(PL_ONE, { excludeTerms: [] });
    const multiPlPreviewVisible = previewChannelFilter(store.getData(), PL_ONE, {
      excludeTerms: ["Review"],
    });
    assert.equal(
      multiPlPreviewVisible.hiddenVideos.some((v) => v.id === vid(21)),
      false,
    );
    await store.updateChannel(PL_ONE, { excludeTerms: ["Review"] });
    assert.equal(evaluateVideoVisibility(store.getVideo(vid(21))!, store.getData()).hidden, false);

    // Once PL_TWO also excludes "Review" (and PL_THREE requires "Lecture"), previewing PL_TWO before save hides vid(21), matching saved visibility!
    const pl2PreviewHides = previewChannelFilter(store.getData(), PL_TWO, {
      excludeTerms: ["Review"],
    });
    assert.equal(
      pl2PreviewHides.hiddenVideos.some((v) => v.id === vid(21)),
      true,
    );
    await store.updateChannel(PL_TWO, { excludeTerms: ["Review"] });
    assert.equal(evaluateVideoVisibility(store.getVideo(vid(21))!, store.getData()).hidden, true);
  });

  it("counts channel filter and membership conflicts in backup preview, rejects stale previews on term/membership changes, preserves intentionally cleared local settings by default, restores new channels, and preserves unrelated imports", async () => {
    const CH_CLEAR_MEM = "UC" + "m".repeat(22);
    const CH_CLEAR_FILT = "UC" + "f".repeat(22);
    const CH_BOTH = "UC" + "b".repeat(22);
    const CH_NEW = "UC" + "n".repeat(22);

    // Build source backup with nested collections, multiple memberships, and filter terms
    const sourceStore = new OpenTubeStore(new MemoryStorageAdapter());
    await sourceStore.load();
    const colEng = await sourceStore.createCollection("Engineering", null);
    const colTech = await sourceStore.createCollection("Tech", colEng.id);
    const colHobby = await sourceStore.createCollection("Hobbies", null);

    await sourceStore.addChannel({
      id: CH_CLEAR_MEM,
      title: "Cleared Memberships Locally",
      collectionIds: [colTech.id, colHobby.id],
    });
    await sourceStore.addChannel({
      id: CH_CLEAR_FILT,
      title: "Cleared Filters Locally",
      collectionIds: [colEng.id],
      includeTerms: ["lecture", "seminar"],
      excludeTerms: ["shorts"],
    });
    await sourceStore.addChannel({
      id: CH_BOTH,
      title: "Edited Both Locally",
      collectionIds: [colEng.id],
      excludeTerms: ["sponsor"],
    });
    await sourceStore.addChannel({
      id: CH_NEW,
      title: "Brand New Channel From Backup",
      collectionIds: [colTech.id, colHobby.id],
      includeTerms: ["deep dive"],
      excludeTerms: ["trailer"],
    });

    const rawBackup = exportLibraryJson(sourceStore.getData());

    // Local store starts from the backup state, then user intentionally clears/edits settings and deletes CH_NEW
    const localStore = new OpenTubeStore(new MemoryStorageAdapter());
    await localStore.load();
    await importLibraryJson(localStore, rawBackup);

    // 1) Intentionally clear ALL collection memberships on CH_CLEAR_MEM
    await localStore.updateChannel(CH_CLEAR_MEM, { collectionId: null, collectionIds: [] });
    assert.deepEqual(localStore.getChannelCollectionIds(CH_CLEAR_MEM), []);

    // 2) Intentionally clear ALL filter terms on CH_CLEAR_FILT
    await localStore.updateChannel(CH_CLEAR_FILT, { includeTerms: [], excludeTerms: [] });
    assert.equal(localStore.getChannel(CH_CLEAR_FILT)?.includeTerms, undefined);
    assert.equal(localStore.getChannel(CH_CLEAR_FILT)?.excludeTerms, undefined);

    // 3) Edit both membership and filter terms on CH_BOTH
    await localStore.updateChannel(CH_BOTH, {
      collectionIds: [colHobby.id],
      collectionId: colHobby.id,
      includeTerms: ["workshop"],
      excludeTerms: ["unboxing"],
    });

    // 4) Remove CH_NEW locally so it will be re-added as a new channel from backup
    await localStore.removeChannel(CH_NEW, false);

    // Preview backup: counts 1 new channel, 2 filter conflicts (CH_CLEAR_FILT, CH_BOTH), 2 membership conflicts (CH_CLEAR_MEM, CH_BOTH), 3 total channelConflicts
    const review1 = reviewBackup(localStore, rawBackup);
    assert.equal(review1.counts.channels, 1);
    assert.equal(review1.filterConflicts, 2);
    assert.equal(review1.membershipConflicts, 2);
    assert.equal(review1.channelConflicts, 3);
    assert.equal(review1.counts.filterConflicts, 2);
    assert.equal(review1.counts.membershipConflicts, 2);
    assert.equal(review1.counts.channelConflicts, 3);

    // Stale preview rejection A: editing channel filter terms after preview rejects with StaleBackupPreview
    await localStore.updateChannel(CH_CLEAR_MEM, { excludeTerms: ["ad"] });
    await assert.rejects(
      () => importLibraryJson(localStore, rawBackup, { validatePreview: review1.validate }),
      StaleBackupPreview,
    );
    await localStore.updateChannel(CH_CLEAR_MEM, { excludeTerms: [] });

    // Stale preview rejection B: editing channel collection memberships after preview rejects with StaleBackupPreview
    const review2 = reviewBackup(localStore, rawBackup);
    await localStore.addChannelToCollection(CH_CLEAR_FILT, colHobby.id);
    await assert.rejects(
      () => importLibraryJson(localStore, rawBackup, { validatePreview: review2.validate }),
      StaleBackupPreview,
    );
    await localStore.removeChannelFromCollection(CH_CLEAR_FILT, colHobby.id);

    // UI preview & default merge in ImportExportModal (English + German check)
    async function flushModal() {
      for (let i = 0; i < 6; i += 1) await new Promise<void>((r) => setImmediate(r));
    }
    try {
      __setTestLanguage("de-DE");
      const deModal = new ImportExportModal({} as App, localStore);
      const deRoot = createModalDom();
      (deModal as any).contentEl = deRoot;
      deModal.onOpen();
      const deArea = deRoot.findAll((n: any) => n.tagName === "TEXTAREA")[0]!;
      deArea.value = rawBackup;
      deRoot.findButton("Importvorschau")!.click();
      await flushModal();
      const deStatus = deRoot.findAll((n: any) => n.cls.has("opentube-modal-status"))[0]!;
      assert.match(deStatus.text, /2 abweichende Kanalfilter/);
      assert.match(deStatus.text, /2 abweichende Sammlungszuordnungen/);
      assert.match(deStatus.text, /Lokale Kanalfilter und Sammlungszuordnungen bleiben erhalten/);
    } finally {
      __setTestLanguage(undefined);
    }

    const enModal = new ImportExportModal({} as App, localStore);
    const enRoot = createModalDom();
    let modalClosed = false;
    enModal.close = () => {
      modalClosed = true;
    };
    (enModal as any).contentEl = enRoot;
    enModal.onOpen();
    const enArea = enRoot.findAll((n: any) => n.tagName === "TEXTAREA")[0]!;
    enArea.value = rawBackup;
    enRoot.findButton("Preview import")!.click();
    await flushModal();
    const enStatus = enRoot.findAll((n: any) => n.cls.has("opentube-modal-status"))[0]!;
    assert.match(enStatus.text, /1 new channel/);
    assert.match(enStatus.text, /2 channel filter conflicts/);
    assert.match(enStatus.text, /2 collection membership conflicts/);
    assert.match(enStatus.text, /Local channel filters and collections will be kept\./);

    // Confirm merge with default settings -> preserves cleared memberships, cleared filters, and edited settings, while restoring CH_NEW!
    enRoot.findButton("Merge backup")!.click();
    await flushModal();
    assert.equal(modalClosed, true);

    assert.deepEqual(localStore.getChannelCollectionIds(CH_CLEAR_MEM), []);
    assert.equal(localStore.getChannel(CH_CLEAR_MEM)?.collectionId, null);
    assert.equal(localStore.getChannel(CH_CLEAR_FILT)?.includeTerms, undefined);
    assert.equal(localStore.getChannel(CH_CLEAR_FILT)?.excludeTerms, undefined);
    assert.deepEqual(localStore.getChannelCollectionPaths(CH_CLEAR_FILT), ["Engineering"]);
    assert.deepEqual(localStore.getChannelCollectionPaths(CH_BOTH), ["Hobbies"]);
    assert.deepEqual(localStore.getChannel(CH_BOTH)?.includeTerms, ["workshop"]);
    assert.deepEqual(localStore.getChannel(CH_BOTH)?.excludeTerms, ["unboxing"]);

    // New channel CH_NEW restored with full memberships and filter terms from backup!
    assert.deepEqual(localStore.getChannelCollectionPaths(CH_NEW), [
      "Engineering/Tech",
      "Hobbies",
    ]);
    assert.deepEqual(localStore.getChannel(CH_NEW)?.includeTerms, ["deep dive"]);
    assert.deepEqual(localStore.getChannel(CH_NEW)?.excludeTerms, ["trailer"]);

    // Unrelated OPML and PocketTube imports still preserve existing channels' cleared memberships/filters while adding new channels
    const CH_OPML_NEW = "UC" + "o".repeat(22);
    const opmlXml = `<opml version="2.0"><body><outline text="Hobbies"><outline text="Cleared" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${CH_CLEAR_MEM}"/><outline text="OpmlNew" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=${CH_OPML_NEW}"/></outline></body></opml>`;
    const opmlRes = await importSubscriptionsOpml(localStore, opmlXml);
    assert.equal(opmlRes.channelsAdded, 1);
    assert.deepEqual(localStore.getChannelCollectionIds(CH_CLEAR_MEM), []);
    assert.deepEqual(localStore.getChannelCollectionPaths(CH_OPML_NEW), ["Hobbies"]);

    const CH_PT_NEW = "UC" + "p".repeat(22);
    const ptPlan = previewPocketTube(
      localStore,
      JSON.stringify({
        ysc_settings: { sub_groups: {} },
        Hobbies: [CH_CLEAR_MEM, CH_PT_NEW],
      }),
    );
    await importPocketTube(localStore, ptPlan);
    assert.deepEqual(localStore.getChannelCollectionIds(CH_CLEAR_MEM), []);
    assert.deepEqual(localStore.getChannelCollectionPaths(CH_PT_NEW), ["Hobbies"]);

    // Explicit opt-in restoreChannelSettings: true restores existing channels' backup filters and memberships
    const optInModal = new ImportExportModal({} as App, localStore);
    const optInRoot = createModalDom();
    let optInClosed = false;
    optInModal.close = () => {
      optInClosed = true;
    };
    (optInModal as any).contentEl = optInRoot;
    optInModal.onOpen();
    const restoreChToggle = optInRoot.findAll(
      (n: any) =>
        n.attrs.get("aria-label") ===
        "Restore existing channel filters and collections on JSON import",
    )[0]!;
    restoreChToggle.checked = true;
    restoreChToggle.trigger("change");
    const optInArea = optInRoot.findAll((n: any) => n.tagName === "TEXTAREA")[0]!;
    optInArea.value = rawBackup;
    optInRoot.findButton("Preview import")!.click();
    await flushModal();
    const optInStatus = optInRoot.findAll((n: any) => n.cls.has("opentube-modal-status"))[0]!;
    assert.match(optInStatus.text, /Backup channel filters and collections will replace local ones\./);
    optInRoot.findButton("Merge backup")!.click();
    await flushModal();
    assert.equal(optInClosed, true);

    assert.deepEqual(localStore.getChannelCollectionPaths(CH_CLEAR_MEM), [
      "Engineering/Tech",
      "Hobbies",
    ]);
    assert.deepEqual(localStore.getChannel(CH_CLEAR_FILT)?.includeTerms, ["lecture", "seminar"]);
    assert.deepEqual(localStore.getChannel(CH_CLEAR_FILT)?.excludeTerms, ["shorts"]);
    assert.deepEqual(localStore.getChannelCollectionPaths(CH_BOTH), ["Engineering"]);
    assert.equal(localStore.getChannel(CH_BOTH)?.includeTerms, undefined);
    assert.deepEqual(localStore.getChannel(CH_BOTH)?.excludeTerms, ["sponsor"]);
  });
});
