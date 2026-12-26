import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FuzzySuggestModal, TFile, type App } from "obsidian";
import { Notice, __setTestLanguage } from "./__mocks__/obsidian";
import type OpenTubePlugin from "../src/main";
import { VideoDrafts } from "../src/services/drafts";
import { MemoryVaultAdapter, NoteService } from "../src/services/noteService";
import { TranscriptError } from "../src/services/transcriptError";
import {
  appendQuote,
  parseTranscript,
  pathFor,
  quote,
  saveTranscript,
  selectionStartSeconds,
  type Transcript,
} from "../src/services/transcripts";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { actionMessage } from "../src/ui/i18n";
import { playerTranscript, TranscriptModal } from "../src/ui/transcriptModal";

const VID_A = "QtVid000001";
const VID_UNTIMED = "QtVid000002";

function createDomNode(): any {
  function make(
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
      textContent: opts?.text ?? "",
      value: opts?.attr?.value ?? "",
      type: opts?.type ?? attrs.get("type") ?? "",
      disabled: false,
      hidden: false,
      readOnly: false,
      open: false,
      isConnected: true,
      scrollTop: 0,
      selectionStart: 0,
      selectionEnd: 0,
      children: [] as any[],
      onclick: undefined as undefined | (() => unknown),
      onsubmit: undefined as undefined | ((e: any) => unknown),
      oninput: undefined as undefined | (() => unknown),
      onchange: undefined as undefined | (() => unknown),
      ontoggle: undefined as undefined | (() => unknown),
      createEl(childTag: string, childOpts?: any) {
        const c = make(childTag, childOpts);
        if (childOpts?.value !== undefined) c.value = childOpts.value;
        el.children.push(c);
        if (el.tagName === "SELECT" && childTag.toUpperCase() === "OPTION" && !el.value) {
          el.value = c.value || c.attrs.get("value") || "";
        }
        return c;
      },
      createDiv(divOpts?: any) {
        return el.createEl("div", divOpts);
      },
      createSpan(spanOpts?: any) {
        return el.createEl("span", spanOpts);
      },
      appendText(txt: string) {
        el.text += txt;
        el.textContent = el.text;
      },
      empty() {
        el.children = [];
        el.text = "";
        el.textContent = "";
      },
      setText(txt: string) {
        el.text = txt;
        el.textContent = txt;
      },
      addClass(c: string) {
        for (const p of c.split(/\s+/).filter(Boolean)) cls.add(p);
      },
      removeClass(c: string) {
        for (const p of c.split(/\s+/).filter(Boolean)) cls.delete(p);
      },
      toggleClass(c: string, on?: boolean) {
        if (on ?? !cls.has(c)) cls.add(c);
        else cls.delete(c);
      },
      setSelectionRange(from: number, to: number) {
        el.selectionStart = from;
        el.selectionEnd = to;
        el.trigger("select");
      },
      focus() {},
      addEventListener(ev: string, fn: () => unknown) {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      trigger(ev: string) {
        for (const fn of listeners.get(ev) ?? []) fn();
        if (ev === "click" && el.onclick) el.onclick();
      },
      click() {
        if (!el.disabled) el.trigger("click");
      },
      findAll(pred: (n: any) => boolean): any[] {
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
      findByAria(label: string) {
        return el.findAll((n: any) => n.attrs.get("aria-label") === label)[0];
      },
    };
    return el;
  }
  return make("div");
}

async function flushTurn(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await new Promise<void>((r) => setImmediate(r));
  }
}

describe("Feature 4: Timed Passage Quoting, Source Attribution & Manual Citations", () => {
  it("quotes selected words with the first selected caption timestamp, supports optional Pandoc/bare citekeys and source titles, never invents times on untimed cues, and keeps Markdown portable without OpenTube", async () => {
    const timedDoc: Transcript = {
      id: VID_A,
      title: VID_A, // Bare ID fallback -> must resolve to meaningful human-readable source title!
      cues: parseTranscript(
        "0:00\nLecture overview\n1:10 Laminar boundary layer\n1:25 Turbulent transition begins here\n1:40 Summary",
      ),
    };

    // Default without options upgrades bare-ID title to "YouTube video <id>"
    const fullQuote = quote(timedDoc, { first: 1, last: 2 });
    assert.equal(
      fullQuote,
      `> Laminar boundary layer Turbulent transition begins here\n>\n> [YouTube video ${VID_A} · 1:10](https://www.youtube.com/watch?v=${VID_A}&t=70s)`,
    );

    // Selecting words on the second cue ("Turbulent transition") uses 1:25 (85s) and attaches Pandoc [@settles2001]
    const joined = "Laminar boundary layer\nTurbulent transition begins here";
    const from = joined.indexOf("Turbulent");
    const to = from + "Turbulent transition".length;
    assert.equal(selectionStartSeconds(timedDoc, { first: 1, last: 2 }, { from, to }), 85);

    const pandocQuote = quote(
      timedDoc,
      { first: 1, last: 2 },
      { from, to },
      { title: "Fluid Mechanics Lecture 4", citekey: "@settles2001", citeFormat: "pandoc" },
    );
    assert.equal(
      pandocQuote,
      `> Turbulent transition\n>\n> [Fluid Mechanics Lecture 4 · 1:25](https://www.youtube.com/watch?v=${VID_A}&t=85s) [@settles2001]`,
    );

    // Bare @key citation format
    const bareQuote = quote(
      timedDoc,
      { first: 1, last: 2 },
      { from, to },
      { title: "Fluid Mechanics Lecture 4", citekey: "settles2001", citeFormat: "bare" },
    );
    assert.equal(
      bareQuote,
      `> Turbulent transition\n>\n> [Fluid Mechanics Lecture 4 · 1:25](https://www.youtube.com/watch?v=${VID_A}&t=85s) @settles2001`,
    );

    // Malformed / injection citekey rejected with localized trCitation
    assert.throws(
      () =>
        quote(timedDoc, { first: 1, last: 1 }, undefined, {
          citekey: "bad](https://evil.example)",
        }),
      (err: unknown) => err instanceof TranscriptError && err.code === "trCitation",
    );

    // Untimed and mixed untimed+timed transcripts never invent timestamps
    const mixedDoc: Transcript = {
      id: VID_UNTIMED,
      title: "Archive Transcript",
      cues: [
        { start: null, text: "Unnumbered preface remarks" },
        { start: 45, text: "Timed main statement" },
      ],
    };
    // Selecting only the untimed cue -> start is null (no &t= invented!)
    const untimedOnly = quote(
      mixedDoc,
      { first: 0, last: 1 },
      { from: 0, to: "Unnumbered preface".length },
      { citekey: "arch2026" },
    );
    assert.equal(
      untimedOnly,
      `> Unnumbered preface\n>\n> [Archive Transcript](https://www.youtube.com/watch?v=${VID_UNTIMED}) [@arch2026]`,
    );
    assert.equal(untimedOnly.includes("&t="), false);

    // Spanning from untimed cue into timed cue -> uses first timed cue inside selection (0:45 / 45s)
    const mixedSpan = quote(mixedDoc, { first: 0, last: 1 });
    assert.equal(mixedSpan.includes("&t=45s"), true);

    // Deduplication in standalone research notes
    const vault = new MemoryVaultAdapter();
    await vault.create("Paper/Draft.md", "# Literature Review\n\nExisting paragraph.");
    await appendQuote(vault, "Paper/Draft.md", pandocQuote);
    await assert.rejects(
      () => appendQuote(vault, "Paper/Draft.md", pandocQuote),
      (err: unknown) => err instanceof TranscriptError && err.code === "trDuplicate",
    );
  });

  it("drives TranscriptModal quoting UI in English and German with live first-selected time link, existing note picker, duplicate rejection, and player draft preservation", async () => {
    const files = new Map<string, string>();
    const makeTFile = (p: string) =>
      Object.assign(Object.create(TFile.prototype) as TFile, { path: p, extension: "md" });
    const app = {
      vault: {
        getMarkdownFiles: () => [...files.keys()].map(makeTFile),
        getAbstractFileByPath: (p: string) => (files.has(p) ? makeTFile(p) : null),
        read: async (f: TFile) => files.get(f.path) ?? "",
        create: async (p: string, content: string) => {
          files.set(p, content);
        },
        createFolder: async () => {},
        process: async (f: TFile, fn: (txt: string) => string) => {
          const updated = fn(files.get(f.path) ?? "");
          files.set(f.path, updated);
          return updated;
        },
      },
      workspace: {},
    } as unknown as App;

    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const noteService = new NoteService({
      exists: async (p) => files.has(p),
      read: async (p) => files.get(p) ?? "",
      create: async (p, c) => {
        files.set(p, c);
      },
      modify: async (p, c) => {
        files.set(p, c);
      },
      ensureFolder: async () => {},
      listMarkdownFiles: async (prefix) =>
        [...files.keys()].filter((k) => k.startsWith(prefix + "/")),
      process: async (p, fn) => {
        files.set(p, fn(files.get(p) ?? ""));
      },
    });
    const drafts = new VideoDrafts();
    const plugin = {
      app,
      store,
      noteService,
      drafts,
      canDownloadCaptions: () => false,
    } as unknown as OpenTubePlugin;

    // Seed saved transcript and an existing research note
    files.set("Seminar/Notes.md", "Initial seminar notes.");
    const vaultAdapter = new MemoryVaultAdapter();
    await saveTranscript(vaultAdapter, {
      id: VID_A,
      title: VID_A, // Stored with bare ID so modal upgrades it from player video title!
      cues: parseTranscript("0:12 Einführung in das Thema\n1:35 Wichtige Messergebnisse im Labor"),
    });
    for (const [k, v] of vaultAdapter.files) files.set(k, v);

    // Intercept NotePicker FuzzySuggestModal.prototype.open
    let activePicker: any = null;
    const origOpen = FuzzySuggestModal.prototype.open;
    FuzzySuggestModal.prototype.open = function () {
      activePicker = this;
    };

    try {
      // Simulate active unsaved player draft -> must survive search, selection, and quoting untouched!
      const timeInput = createDomNode();
      const draftArea = createDomNode();
      const binding = drafts.bind(VID_A, timeInput, draftArea);
      timeInput.value = "0:44";
      draftArea.value = "Unsaved player thought in progress";
      binding.update();

      __setTestLanguage("de-DE");
      Notice.messages.length = 0;

      // Mount in-player transcript search panel in German
      const playerRoot = createDomNode();
      playerTranscript(playerRoot, plugin, { id: VID_A, title: "Strömungsmechanik Vorlesung" }, () => {});
      const details = playerRoot.findAll((n: any) => n.cls.has("ot-player-transcript"))[0]!;
      details.open = true;
      details.ontoggle();
      await flushTurn();

      // Search across both cues
      const searchInput = details.findByAria("Transkript dieses Videos durchsuchen")!;
      searchInput.value = "Thema Wichtige";
      const form = details.findAll((n: any) => n.tagName === "FORM")[0]!;
      form.onsubmit({ preventDefault() {} });
      await flushTurn();

      // Intercept TranscriptModal opening when clicking "Zitieren" ("Quote")
      let quoteModal: TranscriptModal | null = null;
      const origModalOpen = TranscriptModal.prototype.open;
      TranscriptModal.prototype.open = function () {
        quoteModal = this;
        (this as any).contentEl = createDomNode();
        (this as any).setTitle = () => {};
        void this.onOpen();
      };

      try {
        details.findButton("Zitieren")!.click();
        await flushTurn();
        assert.ok(quoteModal);
        const qRoot = (quoteModal as any).contentEl;

        // Initially source link points to first cue 0:12 (12s) and upgraded title from bare ID
        const sourceTitleField = qRoot.findByAria("Quellentitel")!;
        assert.equal(sourceTitleField.value, "Strömungsmechanik Vorlesung");
        const initialLink = qRoot.findAll((n: any) => n.tagName === "A")[0]!;
        assert.match(initialLink.attrs.get("href"), /&t=12s$/);

        // Select words strictly on line 2 ("Wichtige Messergebnisse") -> live link updates to 1:35 (95s)!
        const textarea = qRoot.findAll((n: any) => n.tagName === "TEXTAREA")[0]!;
        const startIdx = textarea.value.indexOf("Wichtige");
        textarea.setSelectionRange(startIdx, startIdx + "Wichtige Messergebnisse".length);

        const updatedLink = qRoot.findAll((n: any) => n.tagName === "A")[0]!;
        assert.match(updatedLink.attrs.get("href"), /&t=95s$/);

        // Enter manual Pandoc citekey
        const citeField = qRoot.findByAria("Zitierschlüssel")!;
        citeField.value = "@prandtl1904";

        // 1. Save via existing note picker ("Notiz auswählen…") — excludes OpenTube/Transcripts/
        qRoot.findButton("Notiz auswählen…")!.click();
        await flushTurn();
        assert.ok(activePicker);
        const pickerPaths = activePicker.getItems().map((f: TFile) => f.path);
        assert.deepEqual(pickerPaths, ["Seminar/Notes.md"]);
        activePicker.onChooseItem(makeTFile("Seminar/Notes.md"));
        await flushTurn();

        assert.equal(
          files.get("Seminar/Notes.md"),
          `Initial seminar notes.\n\n> Wichtige Messergebnisse\n>\n> [Strömungsmechanik Vorlesung · 1:35](https://www.youtube.com/watch?v=${VID_A}&t=95s) [@prandtl1904]\n`,
        );

        // Repeat append to same note -> localized German duplicate error!
        activePicker.onChooseItem(makeTFile("Seminar/Notes.md"));
        await flushTurn();
        assert.equal(Notice.messages.at(-1), "Diese Textstelle steht bereits in der Notiz.");

        // 2. Save to video note ("In Videonotiz speichern") + repeat duplicate rejection in German!
        qRoot.findButton("In Videonotiz speichern")!.click();
        await flushTurn();
        const directVideoNotePath = `OpenTube/Videos/YouTube - ${VID_A}.md`;
        assert.ok(files.get(directVideoNotePath)?.includes("[@prandtl1904]"));

        qRoot.findButton("In Videonotiz speichern")!.click();
        await flushTurn();
        assert.equal(Notice.messages.at(-1), "Diese Textstelle steht bereits in der Notiz.");

        // Player draft remained 100% intact throughout!
        assert.equal(drafts.get(VID_A)?.time, "0:44");
        assert.equal(drafts.get(VID_A)?.text, "Unsaved player thought in progress");
      } finally {
        TranscriptModal.prototype.open = origModalOpen;
      }
    } finally {
      FuzzySuggestModal.prototype.open = origOpen;
      __setTestLanguage(undefined);
    }

    // Verify English duplicate error message parity as well
    assert.equal(
      actionMessage(new TranscriptError("trDuplicate")),
      "This passage is already in the note.",
    );
  });
});
