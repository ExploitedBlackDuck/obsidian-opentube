import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Modal, Platform, type App, type Scope, type WorkspaceLeaf } from "obsidian";
import { __setTestLanguage } from "./__mocks__/obsidian";
import { VideoDrafts } from "../src/services/drafts";
import { DraftRecovery } from "../src/storage/draftRecovery";
import { MemoryVaultAdapter, NoteService, timestampNote } from "../src/services/noteService";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { DEFAULT_SETTINGS } from "../src/types/models";
import type OpenTubePlugin from "../src/main";
import { TranscriptModal } from "../src/ui/transcriptModal";
import { saveTranscript, searchTranscripts, pageSize, pathFor } from "../src/services/transcripts";
import { captureControls } from "../src/ui/capture";
import { OpenTubeDashboardView } from "../src/ui/dashboardView";
import { showDraftReview } from "../src/ui/draftReview";
import {
  dismissTouchKeyboard,
  ipadEditor,
  isIpadEnvironment,
  scrollDelta,
} from "../src/ui/ipadEditor";
import { filterMoments, momentPanel } from "../src/ui/momentPanel";
import { OpenTubeSettingTab } from "../src/ui/settingsTab";

interface MockRect {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
  width?: number;
  height?: number;
}

function makeRichElement(tag: string, ownerDocument: any, parent: any = null, opts?: any): any {
  const classes = new Set<string>(
    String(opts?.cls ?? "")
      .split(/\s+/)
      .filter(Boolean),
  );
  const attrs = new Map<string, string>(Object.entries(opts?.attr ?? {}));
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const cssVars = new Map<string, string>();
  let rect: MockRect = { top: 0, bottom: 44 };

  const el: any = {
    tagName: tag.toUpperCase(),
    ownerDocument,
    parentElement: parent,
    isConnected: true,
    children: [] as any[],
    value: opts?.value ?? "",
    text: opts?.text ?? "",
    textContent: opts?.text ?? "",
    disabled: false,
    readOnly: false,
    open: false,
    scrollTop: 0,
    selectionStart: 0,
    selectionEnd: 0,
    attrs,
    cssVars,
    classList: {
      add(...names: string[]) {
        for (const n of names) if (n) classes.add(n);
      },
      remove(...names: string[]) {
        for (const n of names) classes.delete(n);
      },
      contains(n: string) {
        return classes.has(n);
      },
      toggle(n: string, force?: boolean) {
        const shouldHave = force === undefined ? !classes.has(n) : force;
        if (shouldHave) classes.add(n);
        else classes.delete(n);
        return shouldHave;
      },
    },
    style: {
      setProperty(k: string, v: string) {
        cssVars.set(k, v);
      },
      removeProperty(k: string) {
        cssVars.delete(k);
      },
    },
    setCssProps(props: Record<string, string>) {
      for (const [k, v] of Object.entries(props)) {
        if (v) cssVars.set(k, v);
        else cssVars.delete(k);
      }
    },
    setRect(next: MockRect) {
      rect = next;
    },
    getBoundingClientRect() {
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left ?? 0,
        right: rect.right ?? 320,
        width: rect.width ?? 320,
        height: rect.height ?? rect.bottom - rect.top,
      };
    },
    addClass(c: string) {
      for (const part of c.split(/\s+/).filter(Boolean)) classes.add(part);
    },
    removeClass(c: string) {
      for (const part of c.split(/\s+/).filter(Boolean)) classes.delete(part);
    },
    toggleClass(c: string, on?: boolean) {
      el.classList.toggle(c, on);
    },
    setAttr(k: string, v: string) {
      attrs.set(k, v);
    },
    setAttribute(k: string, v: string) {
      attrs.set(k, v);
    },
    getAttribute(k: string) {
      return attrs.get(k) ?? null;
    },
    appendText(t: string) { el.textContent += t; },
    setText(t: string) {
      el.text = t;
      el.textContent = t;
    },
    empty() {
      for (const child of el.children) child.isConnected = false;
      el.children = [];
      el.text = "";
      el.textContent = "";
    },
    remove() {
      el.isConnected = false;
      if (el.parentElement) {
        el.parentElement.children = el.parentElement.children.filter((c: any) => c !== el);
      }
    },
    createEl(childTag: string, childOpts?: any) {
      const child = makeRichElement(childTag, ownerDocument, el, childOpts);
      el.children.push(child);
      return child;
    },
    createDiv(childOpts?: any) {
      return el.createEl("div", childOpts);
    },
    createSpan(childOpts?: any) {
      return el.createEl("span", childOpts);
    },
    contains(target: any): boolean {
      if (target === el) return true;
      return el.children.some((c: any) => c.contains(target));
    },
    closest(selector: string): any {
      let cur: any = el;
      while (cur) {
        if (selector.startsWith(".") && cur.classList?.contains(selector.slice(1))) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector: string): any {
      return el.findAll((n: any) => {
        if (selector.startsWith(".")) return n.classList.contains(selector.slice(1));
        return n.tagName === selector.toUpperCase();
      })[0] ?? null;
    },
    findAll(pred: (n: any) => boolean): any[] {
      const out: any[] = [];
      const walk = (node: any) => {
        if (pred(node)) out.push(node);
        for (const c of node.children) walk(c);
      };
      walk(el);
      return out;
    },
    addEventListener(type: string, fn: (...args: any[]) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, payload: any = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn({ target: el, preventDefault() {}, stopPropagation() {}, ...payload });
      }
    },
    listenerCount(type: string): number {
      return listeners.get(type)?.size ?? 0;
    },
    focus() {
      ownerDocument.activeElement = el;
      let cur: any = el;
      while (cur) {
        cur.dispatch("focusin", { target: el });
        cur = cur.parentElement;
      }
    },
    blur() {
      if (ownerDocument.activeElement === el) {
        ownerDocument.activeElement = null;
      }
      el.dispatch("blur", { target: el });
    },
    setSelectionRange(start: number, end: number) {
      el.selectionStart = start;
      el.selectionEnd = end;
    },
    click() {
      if (el.disabled) return;
      el.onclick?.({ preventDefault() {}, stopPropagation() {} });
      el.dispatch("click");
    },
  };
  return el;
}

function createHarnessWindow(navigatorProps: {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
} = {}) {
  let now = 1000;
  let hidden = false;
  let nextTimerId = 1;
  const timeouts = new Map<number, () => void>();
  const intervals = new Map<number, () => void>();
  const winListeners = new Map<string, Set<(...args: any[]) => void>>();
  const docListeners = new Map<string, Set<(...args: any[]) => void>>();
  const vpListeners = new Map<string, Set<(...args: any[]) => void>>();
  let rafQueue = new Map<number, () => void>();
  let nextRafId = 1;

  const visualViewport = {
    offsetTop: 0,
    height: 820,
    addEventListener(type: string, fn: (...args: any[]) => void) {
      if (!vpListeners.has(type)) vpListeners.set(type, new Set());
      vpListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      vpListeners.get(type)?.delete(fn);
    },
    dispatch(type: string) {
      for (const fn of [...(vpListeners.get(type) ?? [])]) fn();
    },
    totalListeners() {
      let sum = 0;
      for (const s of vpListeners.values()) sum += s.size;
      return sum;
    },
  };

  const win: any = {
    innerHeight: 820,
    navigator: {
      userAgent: navigatorProps.userAgent ?? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      platform: navigatorProps.platform ?? "MacIntel",
      maxTouchPoints: navigatorProps.maxTouchPoints ?? 5,
    },
    visualViewport,
    performance: { now: () => now },
    requestAnimationFrame(cb: () => void) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id: number) {
      rafQueue.delete(id);
    },
    setTimeout(cb: () => void) {
      const id = nextTimerId++;
      timeouts.set(id, cb);
      return id;
    },
    clearTimeout(id?: number) {
      if (id !== undefined) timeouts.delete(id);
    },
    setInterval(cb: () => void) {
      const id = nextTimerId++;
      intervals.set(id, cb);
      return id;
    },
    clearInterval(id?: number) {
      if (id !== undefined) intervals.delete(id);
    },
    addEventListener(type: string, fn: (...args: any[]) => void) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      winListeners.get(type)?.delete(fn);
    },
    dispatch(type: string, event: any = {}) {
      for (const fn of [...(winListeners.get(type) ?? [])]) fn(event);
    },
    totalListeners() {
      let sum = 0;
      for (const s of winListeners.values()) sum += s.size;
      return sum;
    },
  };

  const doc: any = {
    defaultView: win,
    activeElement: null as any,
    get hidden() {
      return hidden;
    },
    setHidden(val: boolean) {
      hidden = val;
    },
    addEventListener(type: string, fn: (...args: any[]) => void) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      docListeners.get(type)?.delete(fn);
    },
    dispatch(type: string) {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn();
    },
    totalListeners() {
      let sum = 0;
      for (const s of docListeners.values()) sum += s.size;
      return sum;
    },
  };

  return {
    win,
    doc,
    visualViewport,
    timeouts,
    intervals,
    advanceTime(ms: number) {
      now += ms;
    },
    flushRaf() {
      const pending = [...rafQueue.values()];
      rafQueue = new Map();
      for (const fn of pending) fn();
    },
    runAllTimeouts() {
      const pending = [...timeouts.entries()];
      timeouts.clear();
      for (const [, fn] of pending) fn();
    },
    stepIntervals() {
      for (const fn of [...intervals.values()]) fn();
    },
  };
}

describe("OpenTube Beta 4: iPad Touch Layout, Keyboard Handling, App Switching & Timestamp Reliability", () => {
  it("detects iPad environments accurately, renders the iPad beta label and playsinline=1 on iPad, and preserves desktop branding and embed behavior", async () => {
    const hostPlatform = Platform as unknown as Record<string, unknown>;
    const prevIos = hostPlatform.isIosApp;
    const prevPhone = hostPlatform.isPhone;
    try {
      hostPlatform.isIosApp = false;
      hostPlatform.isPhone = false;

      // 1. Explicit iPad UA
      assert.equal(
        isIpadEnvironment({
          navigator: { userAgent: "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X)", platform: "iPad", maxTouchPoints: 5 },
        } as unknown as Window),
        true,
      );
      // 2. Modern iPadOS desktop-class WKWebView (MacIntel + multi-touch)
      assert.equal(
        isIpadEnvironment({
          navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 },
        } as unknown as Window),
        true,
      );
      // 3. Desktop macOS (0 touch points) -> false
      assert.equal(
        isIpadEnvironment({
          navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 },
        } as unknown as Window),
        false,
      );
      // 4. iPhone -> false even when isIosApp is true
      hostPlatform.isIosApp = true;
      assert.equal(
        isIpadEnvironment({
          navigator: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)", platform: "iPhone", maxTouchPoints: 5 },
        } as unknown as Window),
        false,
      );
      // 5. Obsidian iOS tablet host -> true
      assert.equal(
        isIpadEnvironment({
          navigator: { userAgent: "Obsidian/1.7.2", platform: "", maxTouchPoints: 0 },
        } as unknown as Window),
        true,
      );
    } finally {
      hostPlatform.isIosApp = prevIos;
      hostPlatform.isPhone = prevPhone;
    }

    // Verify dashboard brand badge, display text, and embedded player playsinline=1 on iPad vs Desktop
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const plugin = {
      store,
      drafts: new VideoDrafts(),
      refreshService: {
        getRuntimeState: () => ({ activeChannelIds: new Set(), isGlobalRefreshing: false }),
        subscribe: () => () => {},
      },
      noteService: { savedMoments: async () => [] },
    } as unknown as OpenTubePlugin;

    const ipadEnv = createHarnessWindow({ platform: "MacIntel", maxTouchPoints: 5 });
    const desktopEnv = createHarnessWindow({ platform: "MacIntel", maxTouchPoints: 0 });

    const ipadView = new OpenTubeDashboardView({} as WorkspaceLeaf, plugin);
    (ipadView as any).containerEl = makeRichElement("div", ipadEnv.doc);
    (ipadView as any).sidebarEl = makeRichElement("div", ipadEnv.doc);
    assert.equal(ipadView.getDisplayText(), "OpenTube · iPad beta");
    (ipadView as any).renderSidebar();
    const ipadBadges = (ipadView as any).sidebarEl.findAll((n: any) =>
      n.classList.contains("ot-ipad-beta-badge"),
    );
    assert.equal(ipadBadges.length, 1);
    assert.equal(ipadBadges[0].text, "iPad beta");

    try {
      __setTestLanguage("de-DE");
      assert.equal(ipadView.getDisplayText(), "OpenTube · iPad-Beta");
      (ipadView as any).renderSidebar();
      const deBadge = (ipadView as any).sidebarEl.findAll((n: any) =>
        n.classList.contains("ot-ipad-beta-badge"),
      )[0];
      assert.equal(deBadge.text, "iPad-Beta");
    } finally {
      __setTestLanguage(undefined);
    }

    // Desktop view omits iPad beta badge and keeps exact "OpenTube" title
    const desktopView = new OpenTubeDashboardView({} as WorkspaceLeaf, plugin);
    (desktopView as any).containerEl = makeRichElement("div", desktopEnv.doc);
    (desktopView as any).sidebarEl = makeRichElement("div", desktopEnv.doc);
    assert.equal(desktopView.getDisplayText(), "OpenTube");
    const clipperBeta = Object.assign(Object.create(plugin), {
      manifest: { id: "opentube-clipper-beta", name: "OpenTube Clipper Beta" },
    });
    const clipperView = new OpenTubeDashboardView({} as WorkspaceLeaf, clipperBeta);
    (clipperView as any).containerEl = makeRichElement("div", desktopEnv.doc);
    assert.equal(clipperView.getDisplayText(), "OpenTube Clipper Beta");
    (desktopView as any).renderSidebar();
    assert.equal(
      (desktopView as any).sidebarEl.findAll((n: any) =>
        n.classList.contains("ot-ipad-beta-badge"),
      ).length,
      0,
    );

    // Embedded player adds iPad beta banner + playsinline=1 on iPad, while preserving desktop URL
    const prevModalProps = Object.getOwnPropertyDescriptors(Modal.prototype);
    try {
      let activeDoc = ipadEnv.doc;
      let lastModalEl: any;
      let lastContentEl: any;
      Object.assign(Modal.prototype, {
        open() {},
        close(this: Modal) {
          this.onClose?.();
        },
      });

      const runPlay = (view: OpenTubeDashboardView, doc: any, start?: number) => {
        activeDoc = doc;
        lastModalEl = makeRichElement("div", activeDoc, null, { cls: "modal" });
        lastContentEl = makeRichElement("div", activeDoc, lastModalEl, { cls: "modal-content" });
        Object.assign(Modal.prototype, {
          modalEl: lastModalEl,
          contentEl: lastContentEl,
          titleEl: makeRichElement("div", activeDoc),
        });
        view.playEmbedded({ id: "M7lc1UVf-VE", title: "Sample Lecture" }, start);
        // Each real modal owns its content even after another modal opens.
        Object.assign(plugin.activePlayer!, {contentEl:lastContentEl,modalEl:lastModalEl});
        const iframe = lastContentEl.querySelector("iframe");
        return { modalEl: lastModalEl, contentEl: lastContentEl, src: iframe?.getAttribute("src") };
      };

      const ipadPlayer = runPlay(ipadView, ipadEnv.doc);
      assert.equal(ipadPlayer.modalEl.classList.contains("is-ipad"), true);
      assert.equal(
        ipadPlayer.src,
        "https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?enablejsapi=1&playsinline=1",
      );
      assert.ok(ipadPlayer.contentEl.querySelector(".ot-ipad-beta-banner"));

      const desktopPlayer = runPlay(desktopView, desktopEnv.doc);
      assert.equal(ipadPlayer.contentEl.querySelector("iframe"),null);
      assert.equal(desktopPlayer.modalEl.classList.contains("is-ipad"), false);
      assert.equal(
        desktopPlayer.src,
        "https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?enablejsapi=1",
      );
      assert.equal(desktopPlayer.contentEl.querySelector(".ot-ipad-beta-banner"), null);
      plugin.drafts.set("M7lc1UVf-VE","1:22","unsaved idea");
      const review = runPlay(ipadView,ipadEnv.doc,0);
      assert.match(review.src,/&start=0&playsinline=1/);
      assert.equal(review.contentEl.querySelector("textarea").value,"unsaved idea");
      assert.equal(review.contentEl.querySelector("input").value,"1:22");
      const timed = runPlay(desktopView,desktopEnv.doc,83);
      assert.match(timed.src,/&start=83$/);
      let openedUrl = "";
      (desktopView as any).rootEl = timed.contentEl;
      timed.contentEl.ownerDocument.defaultView.open = (url:string) => { openedUrl = url; };
      let recorded = 0;
      Object.assign(store, {getVideo:()=>({id:"M7lc1UVf-VE"}), recordVideoOpened:async()=>{
        recorded++;
        throw Error("synthetic disk failure");
      }});
      timed.contentEl.findAll((node:any)=>node.text==="Open in browser")[0].click();
      assert.equal(recorded,1);
      assert.equal(plugin.activePlayer,undefined);
      assert.equal(openedUrl,"https://www.youtube.com/watch?v=M7lc1UVf-VE&t=83s");
    } finally {
      for (const k of Object.keys(Modal.prototype)) {
        if (!Object.prototype.hasOwnProperty.call(prevModalProps, k)) {
          Reflect.deleteProperty(Modal.prototype, k);
        }
      }
      Object.defineProperties(Modal.prototype, prevModalProps);
    }

    // Settings tab documents iPad beta without altering top-level row count (9)
    const settingTab = new OpenTubeSettingTab({} as App, plugin);
    const defs = settingTab.getSettingDefinitions();
    assert.equal(defs.length, 9);
    const adv = defs.find((d): d is Extract<typeof d, { items: unknown[] }> => "items" in d)!;
    assert.ok(adv.items.some((r) => r.name === "iPad touch & playback (beta)"));
  });

  it("handles iPad software keyboard overlap, Split View short-editor compaction, scroll positioning, search keyboard dismissal, and touch CSS targets", async () => {
    // 1. scrollDelta boundary math
    assert.equal(scrollDelta(100, 260, 50, 400), 0);
    assert.equal(scrollDelta(250, 480, 50, 400), 80); // Pushes up above keyboard
    assert.equal(scrollDelta(20, 180, 50, 400), -30); // Pulls down into view
    assert.equal(scrollDelta(100, 500, 50, 300), 50); // Taller than viewport: aligns top
    assert.equal(scrollDelta(100, 200, 300, 250), 0); // Invalid/collapsed viewport

    // 2. ipadEditor visualViewport keyboard overlap + short-editor + scrollTop + cleanup
    const env = createHarnessWindow({ platform: "MacIntel", maxTouchPoints: 5 });
    const modalRoot = makeRichElement("div", env.doc, null, { cls: "modal opentube-player" });
    const modalContent = modalRoot.createDiv({ cls: "modal-content" });
    const editor = modalContent.createDiv({ cls: "ot-capture ot-ipad-editor" });
    const timeInput = editor.createEl("input");
    const grabBtn = editor.createEl("button", { text: "Capture time" });
    const noteBox = editor.createEl("textarea", { cls: "ot-video-notes" });
    const saveBtn = editor.createEl("button", { text: "Save note", cls: "mod-cta" });
    const lectureBtn = editor.createEl("button", { text: "Lecture template", cls: "ot-lecture" });
    assert.ok(grabBtn);

    // Portrait modal: 40..780, software keyboard shrinks visualViewport to height 420 (offsetTop 0)
    modalContent.setRect({ top: 40, bottom: 780 });
    timeInput.setRect({ top: 340, bottom: 384 });
    noteBox.setRect({ top: 392, bottom: 520 });
    saveBtn.setRect({ top: 392, bottom: 436 });
    lectureBtn.setRect({ top: 476, bottom: 520 });

    const disposeEditor = ipadEditor(editor);
    env.visualViewport.height = 420;
    noteBox.focus();
    env.flushRaf();

    // Keyboard covers 780 - 420 = 360px; editor group (340..520 = 180px) fits in visible [48..412] (364px >= 250px)
    assert.equal(modalContent.classList.contains("ot-keyboard-overlap"), true);
    assert.equal(modalContent.cssVars.get("--ot-covered"), "360px");
    assert.equal(editor.classList.contains("ot-short-editor"), false);
    assert.equal(modalContent.scrollTop, 520 - 412); // +108px brings Save & Lecture buttons above keyboard!

    // Landscape / narrow Split View with onscreen keyboard: visible height drops below 250px -> .ot-short-editor activates
    env.visualViewport.height = 260; // visible [48..252] = 204px < 250px
    env.visualViewport.dispatch("resize");
    env.flushRaf();
    assert.equal(editor.classList.contains("ot-short-editor"), true);
    assert.equal(modalContent.cssVars.get("--ot-covered"), "520px");

    // Teardown removes classes, CSS custom property, and all viewport/window listeners
    disposeEditor();
    assert.equal(modalContent.classList.contains("ot-keyboard-overlap"), false);
    assert.equal(editor.classList.contains("ot-short-editor"), false);
    assert.equal(modalContent.cssVars.has("--ot-covered"), false);
    assert.equal(env.visualViewport.totalListeners(), 0);
    assert.equal(env.win.totalListeners(), 0);

    // 3. Touch keyboard dismissal on search Enter (iPad blurs, desktop retains focus)
    const ipadSearch = makeRichElement("input", env.doc);
    ipadSearch.focus();
    assert.equal(env.doc.activeElement, ipadSearch);
    dismissTouchKeyboard(ipadSearch);
    assert.equal(env.doc.activeElement, null);

    const desktopEnv = createHarnessWindow({ platform: "MacIntel", maxTouchPoints: 0 });
    const desktopSearch = makeRichElement("input", desktopEnv.doc);
    desktopSearch.focus();
    dismissTouchKeyboard(desktopSearch);
    assert.equal(desktopEnv.doc.activeElement, desktopSearch);

    // 4. Verify styles.css preserves beta.3 course styles AND includes iPad touch layout rules
    const cssPath = join(fileURLToPath(new URL("..", import.meta.url)), "styles.css");
    const css = await readFile(cssPath, "utf8");
    for (const requiredRule of [
      ".ot-ipad-editor",
      ".ot-short-editor",
      ".ot-keyboard-overlap",
      "--ot-covered",
      ".ot-ipad-beta-badge",
      "clamp(88px, 24cqi, 128px)",
      "max(16px, var(--font-text-size, 16px))",
      ".ot-course-import",
    ]) {
      assert.ok(css.includes(requiredRule), `Missing expected CSS rule: ${requiredRule}`);
    }
  });

  it("preserves unsaved drafts across iPad app switching, resets stale player state on backgrounding, re-handshakes on return, and supports lecture prompts and interrupted-save note checks", async () => {
    const env = createHarnessWindow({ platform: "MacIntel", maxTouchPoints: 5 });
    const modalRoot = makeRichElement("div", env.doc, null, { cls: "modal opentube-player" });
    const modalContent = modalRoot.createDiv({ cls: "modal-content" });
    const playbackBody = modalContent.createDiv({ cls: "ot-playback-body" });

    const postedMessages: any[] = [];
    const frameWindow: any = {
      postMessage(raw: string, targetOrigin: string) {
        assert.equal(targetOrigin, "https://www.youtube-nocookie.com");
        postedMessages.push(JSON.parse(raw));
      },
    };
    const frame = playbackBody.createEl("iframe");
    frame.contentWindow = frameWindow;

    // Opt-in draft recovery backed by in-memory device storage
    let localRecoveryBlob: unknown = null;
    const drafts = new VideoDrafts();
    drafts.connect(
      new DraftRecovery(
        {
          loadLocalStorage: () => localRecoveryBlob,
          saveLocalStorage: (_k, val) => {
            localRecoveryBlob = structuredClone(val);
          },
        },
        () => {},
      ),
    );
    drafts.setRecovery(true);

    const savedEntries: string[] = [];
    const vid = "M7lc1UVf-VE";
    const vault = new MemoryVaultAdapter();
    const noteSvc = new NoteService(vault);

    const dispose = captureControls(
      playbackBody,
      frame,
      vid,
      async (entry) => {
        savedEntries.push(entry);
        await noteSvc.saveDirectNote(vid, "Sample Lecture", DEFAULT_SETTINGS, entry);
      },
      drafts,
      undefined,
      "Enter",
      () => noteSvc.savedMoments(vid, DEFAULT_SETTINGS),
      undefined,
      async (entry) => {
        const path = `${DEFAULT_SETTINGS.notesFolder}/YouTube - ${vid}.md`;
        if (!(await vault.exists(path))) return false;
        return (await vault.read(path)).includes(entry.trim());
      },
    );

    const editor = playbackBody.querySelector(".ot-ipad-editor");
    const at = editor.querySelector("input");
    const text = editor.querySelector("textarea");
    const buttons = editor.findAll((n: any) => n.tagName === "BUTTON");
    const grab = buttons.find((b: any) => b.text === "Capture time")!;
    const save = buttons.find((b: any) => b.text === "Save note")!;
    const lecture = buttons.find((b: any) => b.text === "Lecture template")!;
    const status = editor.querySelector("small");

    const deliver = (info: Record<string, unknown>) => {
      env.win.dispatch("message", {
        source: frameWindow,
        origin: "https://www.youtube-nocookie.com",
        data: JSON.stringify({ event: "infoDelivery", info }),
      });
    };

    // Player reports 1:05 while paused, then user types an uncommitted autocorrect edit and triggers a pending capture
    deliver({ playerState: 2, currentTime: 65.2 });
    env.advanceTime(600);
    at.value = "1:05";
    text.value = "rotation and app switch draft";
    grab.click(); // Enters 1500ms waitForPosition check since paused sample is >450ms old
    assert.equal(grab.disabled, true);
    assert.equal(save.disabled, true);

    // Simulate iPadOS app switch away (visibilitychange -> hidden, plus pagehide)
    env.doc.setHidden(true);
    env.doc.dispatch("visibilitychange");
    env.win.dispatch("pagehide");

    // Uncommitted draft was flushed to VideoDrafts + DraftRecovery, pending timer canceled, buttons re-enabled!
    assert.equal(drafts.get(vid).text, "rotation and app switch draft");
    assert.equal(drafts.get(vid).time, "1:05");
    assert.equal(grab.disabled, false);
    assert.equal(save.disabled, false);
    assert.equal(status.textContent, "Capture canceled. Your edits are kept.");

    // Background ticks while hidden are ignored, and tapping Capture while hidden does not overwrite draft with stale 1:05
    deliver({ playerState: 1, currentTime: 99 });
    grab.click();
    assert.equal(at.value, "1:05");

    // Return to Obsidian (visibilitychange -> visible + pageshow): re-handshakes "listening" and accepts fresh time
    postedMessages.length = 0;
    env.doc.setHidden(false);
    env.doc.dispatch("visibilitychange");
    env.win.dispatch("pageshow");
    env.stepIntervals();
    assert.ok(postedMessages.some((m) => m.event === "listening"));
    assert.equal(text.value, "rotation and app switch draft");

    // Fresh post-return player tick at 2:35 (155s) captures cleanly
    deliver({ playerState: 2, currentTime: 155.4 });
    grab.click();
    assert.equal(at.value, "2:35");

    // Tap Lecture template twice -> inserts prompts ONCE while preserving existing observation & timestamp!
    lecture.click();
    const afterFirstLecture = text.value;
    lecture.click();
    assert.equal(text.value, afterFirstLecture);
    assert.equal(text.value.split("**Key idea**").length - 1, 1);
    assert.ok(text.value.startsWith("rotation and app switch draft\n\n**Key idea** "));

    // Unfilled lecture-only draft is blocked before writing to disk
    const originalDraft = text.value;
    text.value = "**Key idea** \n**Example** \n**Open question** ";
    text.oninput();
    await save.onclick();
    assert.equal(savedEntries.length, 0);
    assert.equal(status.textContent, "Fill in at least one prompt before saving.");

    // Restore observation + filled prompt and double-tap Save note quickly -> exactly ONE entry saved!
    text.value = `${originalDraft}invariant preserved`;
    text.oninput();
    await Promise.all([save.onclick(), save.onclick()]);
    assert.equal(savedEntries.length, 1);
    assert.match(savedEntries[0]!, /\[2:35\]\(https:\/\/www\.youtube\.com\/watch\?v=M7lc1UVf-VE&t=155s\)/);
    assert.equal(at.value, "");
    assert.equal(text.value, "");

    dispose();
    assert.equal(env.doc.totalListeners(), 0);

    // Interrupted-save review banner: "Check saved note" detects already-saved entry and auto-hides when cleared
    const crashedDrafts = new VideoDrafts();
    localRecoveryBlob=[{id:vid,time:"2:35",text:originalDraft+"invariant preserved",pending:true}];
    crashedDrafts.connect(
      new DraftRecovery({
        loadLocalStorage: () => structuredClone(localRecoveryBlob),
        saveLocalStorage: (_k, val) => {localRecoveryBlob=structuredClone(val);},
      }, msg=>assert.fail(msg)),
    );
    assert.equal(crashedDrafts.needsReview(vid), true);
    const reviewRoot = makeRichElement("div", env.doc);
    const syncReview = showDraftReview(reviewRoot, crashedDrafts, vid, async (entry) => {
      const content = await vault.read(`${DEFAULT_SETTINGS.notesFolder}/YouTube - ${vid}.md`);
      return content.includes(entry.trim());
    });
    const checkBtn = reviewRoot.findAll((n: any) => n.text === "Check saved note")[0]!;
    await checkBtn.onclick();
    const reviewStatus = reviewRoot.findAll((n: any) => n.getAttribute("role") === "status")[0]!;
    assert.match(reviewStatus.text, /Matching text found/);

    // Clearing both draft fields clears needsReview and automatically removes the warning banner!
    crashedDrafts.set(vid, "", "");
    syncReview();
    assert.equal(reviewRoot.querySelector(".ot-draft-review"), null);
  });

  it("prevents stale pre-seek timestamps across multi-moment jumps (0:15 -> 2:12 -> 1:23), settles iPad touch scrubs without pointerleave, and supports Saved moments search & focus handoff", async () => {
    const env = createHarnessWindow({ platform: "MacIntel", maxTouchPoints: 5 });
    const modalRoot = makeRichElement("div", env.doc, null, { cls: "modal opentube-player" });
    const modalContent = modalRoot.createDiv({ cls: "modal-content" });
    const playbackBody = modalContent.createDiv({ cls: "ot-playback-body" });

    const postedCommands: any[] = [];
    const frameWindow: any = {
      postMessage(raw: string) {
        postedCommands.push(JSON.parse(raw));
      },
    };
    const frame = playbackBody.createEl("iframe");
    frame.contentWindow = frameWindow;

    const vid = "M7lc1UVf-VE";
    const momentsData = [
      { seconds: 15, label: "Opening overview" },
      { seconds: 30, label: "Router 0!" },
      { seconds: 45, label: "Router 10!" },
      { seconds: 83, label: "Copper lantern benchmark" },
      { seconds: 132, label: "Return path analysis" },
    ];

    let capturedSeek!: (seconds: number) => void;
    const dispose = captureControls(
      playbackBody,
      frame,
      vid,
      async () => {},
      new VideoDrafts(),
      { register() {} } as unknown as Scope,
      "Y",
      async () => momentsData,
      (seekFn) => {
        capturedSeek = seekFn;
      },
    );

    const editor = playbackBody.querySelector(".ot-ipad-editor");
    const at = editor.querySelector("input");
    const grab = editor.findAll((n: any) => n.tagName === "BUTTON" && n.text === "Capture time")[0]!;

    const deliver = (info: Record<string, unknown>) => {
      env.win.dispatch("message", {
        source: frameWindow,
        origin: "https://www.youtube-nocookie.com",
        data: JSON.stringify({ event: "infoDelivery", info }),
      });
    };

    // Start paused at 0:15, jump to 2:12 (132s), then jump to 1:23 (83s)
    deliver({ playerState: 2, currentTime: 15.1 });
    capturedSeek(132);
    env.advanceTime(500);
    deliver({ playerState: 2, currentTime: 132.2 });
    grab.click();
    assert.equal(at.value, "2:12");

    // Now seek from 2:12 -> 1:23 (83s), and simulate YouTube emitting a late pre-seek echo of 132.2s BEFORE 83.0s!
    capturedSeek(83);
    env.advanceTime(60);
    deliver({ currentTime: 132.2 }); // Stale pre-seek echo MUST be ignored!
    env.advanceTime(450);
    grab.click(); // Enters waitForPosition because stale 132s was rejected
    assert.equal(at.value, "2:12"); // Still previous draft text until new position arrives
    deliver({ playerState: 2, currentTime: 83.05 }); // Actual post-seek 1:23 arrives!
    env.advanceTime(120);
    env.runAllTimeouts();
    assert.equal(at.value, "1:23"); // Never reuses stale 2:12!

    // Buffering can precede a stale paused update. The manual draft must
    // survive until the player reports the new position.
    capturedSeek(210);
    deliver({ playerState: 3 });
    env.advanceTime(90);
    deliver({ playerState: 2, currentTime: 83.3 });
    at.value = "0:42";
    at.oninput();
    env.advanceTime(400);
    grab.click();
    assert.equal(at.value, "0:42");
    deliver({ playerState: 2, currentTime: 210.2 });
    env.advanceTime(150);
    env.runAllTimeouts();
    assert.equal(at.value, "3:30");

    // Simulate iPad touch scrub inside iframe (activeElement === frame) followed by direct tap on Capture time
    // WITHOUT any pointerleave event on the iframe!
    env.doc.activeElement = frame;
    grab.dispatch("pointerdown"); // Triggers touch settle window (450ms)
    grab.click(); // Schedules pending capture instead of immediately reading old 1:23!
    deliver({ playerState: 2, currentTime: 45.3 });
    env.advanceTime(460);
    env.runAllTimeouts();
    assert.equal(at.value, "0:45");

    // Verify Saved moments search filtering (01:23 copper, copper return across entries, router 0! vs Router 10!)
    assert.deepEqual(
      filterMoments(momentsData, "01:23 copper").map((m) => m.seconds),
      [83],
    );
    assert.deepEqual(filterMoments(momentsData, "copper return"), []);
    assert.deepEqual(
      filterMoments(momentsData, "router 0!").map((m) => m.seconds),
      [30],
    );

    // Verify Saved moments panel UI, VoiceOver count updates, and Show more moments keyboard focus transfer
    const pagedMoments = Array.from({ length: 45 }, (_, i) => ({
      seconds: i + 1,
      label: i === 0 ? "Router 0!" : i === 10 ? "Router 10!" : `Point ${i}`,
    }));
    const momentsHost = makeRichElement("div", env.doc);
    let jumpedTo = -1;
    momentPanel(
      momentsHost,
      async () => pagedMoments,
      (s) => {
        jumpedTo = s;
      },
    );
    const details = momentsHost.querySelector("details");
    details.open = true;
    details.ontoggle();
    await new Promise<void>((r) => setImmediate(r));

    const summary = details.querySelector("summary");
    const searchInput = details.querySelector("input");
    assert.equal(summary.getAttribute("aria-live"), "polite");
    assert.equal(summary.text, "Saved moments (45)");

    // Activate "Show more moments" with hardware keyboard -> focus transfers to first newly revealed timestamp (0:41)!
    const moreBtn = details.findAll((n: any) => n.tagName === "BUTTON" && n.text === "Show more moments")[0]!;
    moreBtn.click();
    assert.ok(env.doc.activeElement);
    assert.match(env.doc.activeElement.text, /^0:41 · /);
    env.doc.activeElement.click();
    assert.equal(jumpedTo, 41);

    // Filtering updates VoiceOver summary count while keeping search input focused
    searchInput.focus();
    searchInput.value = "router 0!";
    searchInput.oninput();
    assert.equal(summary.text, "Saved moments (1 / 45)");
    assert.equal(env.doc.activeElement, searchInput);

    // Pressing Enter in Saved moments search on iPad dismisses the software keyboard
    searchInput.onkeydown({ key: "Enter", preventDefault() {} });
    assert.equal(env.doc.activeElement, null);

    dispose();
  });
});

it("filters lecture results before reading or paging and respects an empty course",async()=>{
  const vault = new MemoryVaultAdapter();
  const a="M7lc1UVf-VE", b="2x_Y-890123";
  for(const id of [a,b]) await saveTranscript(vault,{id,title:id,
    cues:Array.from({length:pageSize+1},(_,start)=>({start,text:"Shared concept"}))});
  const read = vault.read.bind(vault);
  const reads:string[]=[];
  vault.read = async path=>{ reads.push(path); return read(path); };
  const allowed=new Set([b]);
  const page=await searchTranscripts(vault,"concept",pageSize,()=>true,undefined,allowed);
  assert.equal(page.total,pageSize+1);
  assert.equal(page.results.length,1);
  assert.equal(page.results[0].cue.start,pageSize);
  assert.equal((await searchTranscripts(vault,"concept",0,()=>true,a,allowed)).total,0);
  assert.equal((await searchTranscripts(vault,"concept",0,()=>true,undefined,new Set())).total,0);
  assert.deepEqual(reads,[pathFor(b)]);
});

it("scopes a shared phrase by course, plays a timed result, and clears to include untimed text",async()=>{
  const vault=new MemoryVaultAdapter();
  const a="M7lc1UVf-VE", b="2x_Y-890123";
  for(const id of [a,b]) await saveTranscript(vault,{id,title:id,cues:[{start:id===a?83:null,text:"Shared concept"}]});
  const env=createHarnessWindow({platform:"MacIntel",maxTouchPoints:5});
  const root=makeRichElement("div",env.doc);
  const opened:unknown[]=[];
  const plugin={app:{},store:{getVideo:()=>undefined,listCourses:()=>[a,b].map(id=>({title:id,id,entries:[{id},{id},{}]}))},
    activateDashboardView:(_:boolean,match:unknown)=>opened.push(match)};
  const modal=new TranscriptModal(plugin as unknown as OpenTubePlugin);
  Object.assign(modal,{files:vault,contentEl:root,setTitle:()=>{}});
  (modal as any).library();
  const picker=root.querySelector("select");
  root.querySelector("input").value="Shared concept";
  const change=async(id:string)=>{
    picker.value=id;
    picker.onchange();
    await new Promise(resolve=>setTimeout(resolve,0));
    return root.findAll((el:any)=>el.tagName==="STRONG").map((el:any)=>el.text);
  };
  assert.deepEqual(await change(a),["YouTube video "+a]);
  const play=()=>root.findAll((el:any)=>el.text.startsWith("Play in OpenTube"));
  play()[0].onclick();
  await Promise.resolve();
  assert.deepEqual(opened,[{id:a,title:"YouTube video "+a,start:83}]);
  assert.deepEqual(await change(b),["YouTube video "+b]);
  assert.equal(play().length,0);
  assert.equal(root.querySelector("a").getAttribute("href"),"https://www.youtube.com/watch?v="+b);
  assert.deepEqual((await change("")).sort(),["YouTube video "+a,"YouTube video "+b].sort());
  assert.equal(root.querySelector("input").value,"Shared concept");
});

it("keeps lesson order and clears stale filters after importing an unrelated video",async()=>{
  const vault=new MemoryVaultAdapter();
  const a="M7lc1UVf-VE", b="2x_Y-890123", c="abcDEF12345";
  for(const id of [a,b,c]) await saveTranscript(vault,{id,title:id,cues:[{start:0,text:"Week one"}]});
  const env=createHarnessWindow({platform:"MacIntel",maxTouchPoints:0});
  const root=makeRichElement("div",env.doc);
  const courses=[{id:"one",title:"Calculus",entries:[{id:a,title:"Limits"},{id:b,title:"Rates"},{id:a,title:"Repeat"}]},
    {id:"two",title:"Calculus",entries:[]}];
  const plugin={app:{},store:{listCourses:()=>courses,getVideo:(id:string)=>id===c?{title:"Extra"}:undefined}};
  const modal=new TranscriptModal(plugin as unknown as OpenTubePlugin);
  Object.assign(modal,{files:vault,contentEl:root,setTitle:()=>{}});
  const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
  const titles=()=>root.findAll((e:any)=>e.tagName==="STRONG").map((e:any)=>e.text);
  const library=async()=>{(modal as any).library();await tick();};
  await library();
  const picker=root.querySelector("select");
  assert.deepEqual(picker.children.slice(1).map((e:any)=>e.text),["Calculus · one","Calculus · two"]);
  picker.value="two";picker.onchange();await tick();
  assert.match(root.querySelector("p").textContent,/No saved transcripts for this course/);
  picker.value="one";picker.onchange();await tick();
  assert.deepEqual(titles(),["Limits","Rates"]);
  courses.shift();
  await library();
  assert.equal(root.querySelector("select").children.at(-1).disabled,true);
  assert.deepEqual(titles(),[]);
  Object.assign(modal,{videoFilter:c});
  await library();
  root.findAll((e:any)=>e.text==="All videos")[0].onclick();
  await tick();
  assert.equal(root.querySelector("select").value,"");
  assert.equal(titles().length,3);
  assert.ok(titles().includes("Extra"));
});

it("drops a slow read after cancellation without returning the stale match",async()=>{
  const vault=new MemoryVaultAdapter();
  await saveTranscript(vault,{id:"M7lc1UVf-VE",title:"Limits",cues:[{start:0,text:"Old"}]});
  const read=vault.read.bind(vault);
  let current=true;
  vault.read=async path=>{current=false;return read(path);};
  assert.equal((await searchTranscripts(vault,"Old",0,()=>current)).total,0);
});
