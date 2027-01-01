import { it } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import { ClipperPlayback } from "../src/ui/clipperPlayback";
import { readClippedTranscript } from "../src/services/clipperTranscript";

it("queues a section until player readiness, then seeks sections and raw cues in one frame", () => {
  const id = "OTdemo12345";
  const clip = readClippedTranscript([
    "## Start (0:00)", "## Review (1:05–2:00)",
    "> [!note]- Transcript", "> **1:12** · Sentence",
  ].join("\n"), { source: "https://youtu.be/" + id }, "Test");
  assert.ok(clip);
  const commands: unknown[] = [];
  const listeners = new Map<string, (event: MessageEvent) => void>();
  const doc = { defaultView: {
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 2, clearTimeout() {},
    addEventListener(name: string, fn: (event: MessageEvent) => void) { listeners.set(name, fn); },
    removeEventListener(name: string) { listeners.delete(name); },
  } };
  const origin = "https://www.youtube-nocookie.com";
  const player = {
    postMessage(raw: string, target: string) {
      assert.equal(target, origin);
      const message = JSON.parse(raw);
      if (message.event === "command") commands.push([message.func, ...message.args]);
    },
  };
  const buttons = new Map<string, ElementStub>();
  const labels: string[] = [];
  class ElementStub {
    ownerDocument = doc;
    contentWindow = player;
    onclick?: () => void;
    createDiv() { return new ElementStub(); }
    createEl(tag: string, options?: { text?: string }) {
      const el = new ElementStub();
      if (tag === "button") buttons.set(options!.text!, el);
      if (tag === "summary") labels.push(options!.text!);
      return el;
    }
    createSpan() {}
    setText() {}
    addClass() {}
    empty() {}
    addEventListener() {}
    removeEventListener() {}
  }
  let closed = false;
  const modal = new ClipperPlayback({} as App, clip, () => { closed = true; });
  Object.assign(modal, { containerEl: new ElementStub(), contentEl: new ElementStub(),
    titleEl: new ElementStub(), modalEl: new ElementStub() });
  modal.openForNote(doc as unknown as Document);
  assert.deepEqual(labels, ["Transcript (1)"]);
  assert.deepEqual([...buttons.keys()], ["0:00–1:05 · Start", "1:05–2:00 · Review", "1:12"]);
  buttons.get("1:05–2:00 · Review")!.onclick!();
  assert.deepEqual(commands, []);
  listeners.get("message")!({ source: player, origin, data: JSON.stringify({
    event: "infoDelivery", info: { videoData: { video_id: id }, playerState: 1, currentTime: 5 },
  }) } as unknown as MessageEvent);
  buttons.get("1:12")!.onclick!();
  buttons.get("0:00–1:05 · Start")!.onclick!();
  assert.deepEqual(commands, [["seekTo", 65, true], ["seekTo", 72, true], ["seekTo", 0, true]]);
  modal.onClose();
  assert.ok(closed);
  assert.equal(listeners.size, 0);
});
