import { it } from "node:test";
import { expect } from "expect";
import { fn } from "jest-mock";
import { Modal, Platform, type WorkspaceLeaf } from "obsidian";
import { OpenTubeDashboardView } from "../src/ui/dashboardView";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import type OpenTubePlugin from "../src/main";

it("saves Ask every time and keeps the browser default for existing installs", async () => {
  const adapter = new MemoryStorageAdapter();
  const store = new OpenTubeStore(adapter);
  await store.load();
  expect(store.getSettings().playback).toBe("browser");
  await store.updateSettings({ playback: "ask" });
  const loaded = new OpenTubeStore(adapter);
  await loaded.load();
  expect(loaded.getSettings().playback).toBe("ask");
});

it("waits for an explicit choice and only dispatches the selected player", async () => {
  const controls = new Map<string, {onclick?: () => void}>();
  const content = {
    createDiv: () => content,
    createSpan: (opts: {text: string}) => content.createEl("span", opts),
    createEl(tag: string, opts: {text: string}) {
      expect(tag).not.toBe("iframe");
      const button = {};
      if (tag === "button") controls.set(opts.text, button);
      return button;
    }
  };
  class Dialog {
    titleEl = {setText: fn()};
    contentEl = content;
    open = fn();
    close = fn();
  }
  const dialog = new Dialog();
  Object.assign(Modal.prototype, dialog);
  const writeText = fn();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {clipboard: {writeText}} });
  try {
    const store = {getSettings: () => ({playback:"ask"}), recordVideoOpened: fn()};
    const view = new OpenTubeDashboardView({} as WorkspaceLeaf, {store,refreshService:{getRuntimeState:()=>({})}} as unknown as OpenTubePlugin);
    const playEmbedded = fn(), openDuck = fn(), openVideoOnYouTube = fn();
    Object.assign(view, {playEmbedded, openDuck, openVideoOnYouTube});
    const video = {id:"11111111111", title:"Test"};
    const show = () => (view as unknown as {playDefault(v: typeof video):void}).playDefault(video);
    show();
    controls.get("Cancel")!.onclick!();
    show();
    await controls.get("Copy link")!.onclick!();
    expect(writeText).toHaveBeenCalledWith("https://www.youtube.com/watch?v=11111111111");
    expect(store.recordVideoOpened).not.toHaveBeenCalled();
    for (const fn of [playEmbedded, openDuck, openVideoOnYouTube]) expect(fn).not.toHaveBeenCalled();
    for (const name of ["DuckDuckGo for Mac","Default browser","In Obsidian"]) {
      show();
      controls.get(name)!.onclick!();
    }
    for (const fn of [playEmbedded, openDuck, openVideoOnYouTube]) { expect(fn).toHaveBeenCalledTimes(1); expect(fn).toHaveBeenCalledWith(video); }
    controls.clear();
    Platform.isMacOS = false;
    show();
    expect(controls.has("DuckDuckGo for Mac")).toBe(false);
  } finally {
    Platform.isMacOS = true;
    if (previous) Object.defineProperty(globalThis, "navigator", previous);
    else Reflect.deleteProperty(globalThis, "navigator");
    for (const key of Object.keys(dialog)) Reflect.deleteProperty(Modal.prototype,key);
  }
});

it("limits the embed URL and permissions, then clears the frame before browser fallback", () => {
  const frames: Record<string,string>[] = [];
  const buttons = new Map<string, () => void>();
  const record = fn(), recordVideoOpened = fn(), openVideoOnYouTube = fn();
  const dialog = {
    modalEl: {addClass: fn()}, titleEl: {setText: fn()},
    open: fn(),
    close(this: Modal) { this.onClose(); },
    contentEl: {
      createDiv(){return this;},
      empty() { frames.length = 0; },
      createEl(tag: string, options: {attr: Record<string,string>, text: string}) {
        if (tag === "iframe") frames.push(options.attr);
        return {ownerDocument:{defaultView:null},addEventListener(event: string, handler: () => void) {
          if (event === "click") buttons.set(options.text, handler);
        }};
      },
    },
  };
  Object.assign(Modal.prototype, dialog);
  try {
    const store = {getVideo: () => video, getSettings: () => ({playback:"embedded"}), activity:{record}, recordVideoOpened};
    const view = new OpenTubeDashboardView({} as WorkspaceLeaf,
      {store,refreshService:{getRuntimeState:()=>({})}} as unknown as OpenTubePlugin);
    Object.assign(view, {openVideoOnYouTube});
    const video = {id:"dSysVid0001",title:"Demo"};
    (view as unknown as {playEmbedded(v:typeof video):void}).playEmbedded(video);
    expect(frames).toEqual([{
      src:"https://www.youtube-nocookie.com/embed/dSysVid0001?enablejsapi=1", title:"Demo",
      allow:"encrypted-media; picture-in-picture; fullscreen",
      referrerpolicy:"strict-origin-when-cross-origin", allowfullscreen:"",
    }]);
    expect(record).toHaveBeenCalledWith("embed");
    expect(recordVideoOpened).toHaveBeenCalledWith(video.id);
    expect(openVideoOnYouTube).not.toHaveBeenCalled();
    buttons.get("Open in browser")!();
    expect(frames).toHaveLength(0);
    expect(openVideoOnYouTube).toHaveBeenCalledWith(video);
  } finally {
    for (const key of Object.keys(dialog)) Reflect.deleteProperty(Modal.prototype,key);
  }
});

it("defaults to Shift Enter and remembers the capture choice across restarts",async()=>{
  const adapter=new MemoryStorageAdapter();
  const store=new OpenTubeStore(adapter);
  await store.load();
  expect(store.getSettings().captureKey).toBe("Enter");
  for (const key of ["Y","off","unknown"] as const) {
    await store.updateSettings({captureKey:key as ReturnType<typeof store.getSettings>["captureKey"]});
    const restarted=new OpenTubeStore(adapter);
    await restarted.load();
    expect(restarted.getSettings().captureKey).toBe(key==="unknown" ? "Enter" : key);
  }
});
