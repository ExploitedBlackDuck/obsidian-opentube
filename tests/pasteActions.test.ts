import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Modal, type WorkspaceLeaf } from "obsidian";
import type OpenTubePlugin from "../src/main";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { OpenTubeDashboardView } from "../src/ui/dashboardView";

interface SimulatedNode {
  tagName: string;
  text: string;
  cls: string;
  value: string;
  disabled: boolean;
  attrs: Map<string, string>;
  children: SimulatedNode[];
  parent: SimulatedNode | null;
  ownerDocument: { defaultView: null };
  type: string;
  onclick?: (evt: {
    defaultPrevented: boolean;
    propagationStopped: boolean;
    preventDefault(): void;
    stopPropagation(): void;
  }) => void;
  onkeydown?: (evt: Partial<KeyboardEvent> & { defaultPrevented: boolean; preventDefault(): void }) => void;
  onsubmit?: (evt: { submitter?: SimulatedNode; defaultPrevented: boolean; preventDefault(): void }) => void;
  createEl(
    tag: string,
    opts?: { type?: string; cls?: string; text?: string; attr?: Record<string, string> },
  ): SimulatedNode;
  setText(val: string): void;
  getAttribute(name: string): string | null;
  setAttribute(name: string, val: string): void;
  focus(): void;
  blur(): void;
  click(): void;
  pressEnter(): void;
  findAll(pred: (n: SimulatedNode) => boolean): SimulatedNode[];
}

/**
 * Simulates Obsidian 1.16.2's createEl behavior where top-level `options.type`
 * is ignored on `<button>` elements (defaulting `<button>` inside `<form>` to
 * `type === "submit"` unless set via `attr.type` or explicit `button.type = ...`).
 */
function createObsidian116FormRoot(): SimulatedNode {
  const ownerDocument = { defaultView: null };

  function makeNode(
    tag: string,
    parent: SimulatedNode | null,
    opts?: { type?: string; cls?: string; text?: string; attr?: Record<string, string> },
  ): SimulatedNode {
    const upper = tag.toUpperCase();
    const attrs = new Map<string, string>();
    // Obsidian applies options.type to <input>, NOT to <button>!
    if (upper === "INPUT" && opts?.type) {
      attrs.set("type", opts.type);
    }
    for (const [k, v] of Object.entries(opts?.attr ?? {})) {
      attrs.set(k, v);
    }

    const enclosingForm = (): SimulatedNode | null => {
      let cur: SimulatedNode | null = parent;
      while (cur) {
        if (cur.tagName === "FORM") return cur;
        cur = cur.parent;
      }
      return null;
    };

    const node: SimulatedNode = {
      tagName: upper,
      text: opts?.text ?? "",
      cls: opts?.cls ?? "",
      value: "",
      disabled: false,
      attrs,
      children: [],
      parent,
      ownerDocument,
      get type(): string {
        const raw = attrs.get("type");
        if (upper === "BUTTON") {
          return raw === "button" || raw === "reset" || raw === "submit" ? raw : "submit";
        }
        return raw ?? "";
      },
      set type(next: string) {
        attrs.set("type", next);
      },
      createEl(childTag, childOpts) {
        const child = makeNode(childTag, node, childOpts);
        node.children.push(child);
        return child;
      },
      setText(val: string) {
        node.text = val;
      },
      getAttribute(name: string) {
        return attrs.get(name) ?? null;
      },
      setAttribute(name: string, val: string) {
        attrs.set(name, val);
      },
      focus() {},
      blur() {},
      click() {
        if (node.disabled) return;
        const clickEvt = {
          defaultPrevented: false,
          propagationStopped: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
          stopPropagation() {
            this.propagationStopped = true;
          },
        };
        node.onclick?.(clickEvt);
        // Browser default action: clicking a submit button inside a <form> submits the form unless prevented
        if (upper === "BUTTON" && node.type === "submit" && !clickEvt.defaultPrevented) {
          const form = enclosingForm();
          form?.onsubmit?.({
            submitter: node,
            defaultPrevented: false,
            preventDefault() {
              this.defaultPrevented = true;
            },
          });
        }
      },
      pressEnter() {
        const keyEvt = {
          key: "Enter",
          isComposing: false,
          shiftKey: false,
          altKey: false,
          metaKey: false,
          ctrlKey: false,
          defaultPrevented: false,
          preventDefault() {
            this.defaultPrevented = true;
          },
        };
        node.onkeydown?.(keyEvt);
        // Browser implicit submission when pressing Enter inside a text input in a <form>
        if (upper === "INPUT" && !keyEvt.defaultPrevented) {
          const form = enclosingForm();
          const submitBtn = form?.findAll((n) => n.tagName === "BUTTON" && n.type === "submit")[0];
          if (form && submitBtn && !submitBtn.disabled) {
            form.onsubmit?.({
              submitter: submitBtn,
              defaultPrevented: false,
              preventDefault() {
                this.defaultPrevented = true;
              },
            });
          }
        }
      },
      findAll(pred) {
        const out: SimulatedNode[] = [];
        const walk = (n: SimulatedNode) => {
          if (pred(n)) out.push(n);
          for (const c of n.children) walk(c);
        };
        walk(node);
        return out;
      },
    };
    return node;
  }

  return makeNode("div", null);
}

describe("pasteVideo() button types & form submission in Obsidian 1.16.2", () => {
  it("sets explicit DOM button types, keeps Create or open note from submitting Play, and preserves Enter for Play", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();
    const plugin = {
      store,
      refreshService: {
        getRuntimeState: () => ({ activeChannelIds: new Set(), isGlobalRefreshing: false }),
      },
    } as unknown as OpenTubePlugin;

    const prevModalProps = Object.getOwnPropertyDescriptors(Modal.prototype);
    try {
      let currentRoot = createObsidian116FormRoot();
      let closedCount = 0;

      Object.assign(Modal.prototype, {
        titleEl: { setText() {} },
        open(this: Modal) {},
        close(this: Modal) {
          closedCount += 1;
        },
      });

      const openDialog = () => {
        currentRoot = createObsidian116FormRoot();
        Object.assign(Modal.prototype, { contentEl: currentRoot });
        const view = new OpenTubeDashboardView({} as WorkspaceLeaf, plugin);
        const played: Array<{ id: string; title: string }> = [];
        const noted: Array<{ id: string; title: string; entry: string; open: boolean }> = [];
        (view as unknown as { playEmbedded: (v: { id: string; title: string }) => void }).playEmbedded = (v) => {
          played.push(v);
        };
        (
          view as unknown as {
            noteForLink: (v: { id: string; title: string }, entry: string, open: boolean) => Promise<void>;
          }
        ).noteForLink = async (v, entry, open) => {
          noted.push({ ...v, entry, open });
        };
        view.pasteVideo();

        const form = currentRoot.findAll((n) => n.tagName === "FORM")[0]!;
        const inputs = form.findAll((n) => n.tagName === "INPUT");
        const buttons = form.findAll((n) => n.tagName === "BUTTON");
        const playBtn = buttons.find((b) => b.text === "Play in Obsidian")!;
        const noteBtn = buttons.find((b) => b.text === "Create or open note")!;
        return { form, url: inputs[0]!, title: inputs[1]!, playBtn, noteBtn, played, noted };
      };

      // 1. Explicit DOM button types even when Obsidian createEl ignores top-level options.type
      const d1 = openDialog();
      assert.equal(d1.playBtn.type, "submit");
      assert.equal(d1.playBtn.getAttribute("type"), "submit");
      assert.equal(d1.noteBtn.type, "button");
      assert.equal(d1.noteBtn.getAttribute("type"), "button");

      // 2. Clicking "Create or open note" saves/opens the note ONLY and NEVER submits Play
      d1.url.value = "https://www.youtube.com/watch?v=M7lc1UVf-VE";
      d1.title.value = "Standalone Lecture";
      d1.noteBtn.click();
      await new Promise<void>((r) => setImmediate(r));
      assert.equal(d1.played.length, 0);
      assert.deepEqual(d1.noted, [
        { id: "M7lc1UVf-VE", title: "Standalone Lecture", entry: "", open: true },
      ]);
      assert.equal(closedCount, 1);

      // 3. Guard holds even if a host forces onsubmit with submitter === noteBtn
      const dGuard = openDialog();
      dGuard.url.value = "https://youtu.be/M7lc1UVf-VE";
      dGuard.form.onsubmit!({
        submitter: dGuard.noteBtn,
        defaultPrevented: false,
        preventDefault() {},
      });
      await new Promise<void>((r) => setImmediate(r));
      assert.equal(dGuard.played.length, 0);

      // 4. Clicking "Play in Obsidian" opens embedded player ONLY
      const d2 = openDialog();
      d2.url.value = "https://youtu.be/M7lc1UVf-VE";
      d2.playBtn.click();
      await new Promise<void>((r) => setImmediate(r));
      assert.equal(d2.noted.length, 0);
      assert.deepEqual(d2.played, [{ id: "M7lc1UVf-VE", title: "YouTube video M7lc1UVf-VE" }]);

      // 5. Pressing Enter in URL or Title input triggers Play (never Create or open note)
      const d3 = openDialog();
      d3.url.value = "https://www.youtube.com/watch?v=M7lc1UVf-VE";
      d3.title.value = "Enter Key Play";
      d3.url.pressEnter();
      await new Promise<void>((r) => setImmediate(r));
      assert.equal(d3.noted.length, 0);
      assert.deepEqual(d3.played, [{ id: "M7lc1UVf-VE", title: "Enter Key Play" }]);

      const d4 = openDialog();
      d4.url.value = "https://www.youtube.com/watch?v=M7lc1UVf-VE";
      d4.title.value = "Title Enter Play";
      d4.title.pressEnter();
      await new Promise<void>((r) => setImmediate(r));
      assert.equal(d4.noted.length, 0);
      assert.deepEqual(d4.played, [{ id: "M7lc1UVf-VE", title: "Title Enter Play" }]);
    } finally {
      for (const k of Object.keys(Modal.prototype)) {
        if (!Object.prototype.hasOwnProperty.call(prevModalProps, k)) {
          Reflect.deleteProperty(Modal.prototype, k);
        }
      }
      Object.defineProperties(Modal.prototype, prevModalProps);
    }
  });
});
