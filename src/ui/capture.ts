import { t } from "./i18n";
import { momentPanel } from "./momentPanel";
import type { Moment } from "../services/moments";
import { registerCapture, type CaptureKey } from "./captureShortcut";
import { showDraftReview } from "./draftReview";
import { Notice, type Scope } from "obsidian";
import { VideoDrafts } from "../services/drafts";
import { clock } from "../services/videoFormat";

const origin = "https://www.youtube-nocookie.com";

// The iframe protocol is best effort. Never load a remote script in Obsidian.
export function playbackTime(event: MessageEvent, frame: Window | null, id: string,
    onIdentity?: (matches:boolean)=>void, onState?: (state:number)=>void): number | undefined {
  if (!frame || event.source !== frame || event.origin !== origin ||
      typeof event.data !== "string" || event.data.length > 128000) return;
  try {
    const message = JSON.parse(event.data) as {
      event?: string; info?: {playerState?:number; currentTime?: number; videoData?: {video_id?: string}};
    };
    if (message?.event !== "infoDelivery" && message?.event !== "initialDelivery") return;
    const video = message.info?.videoData?.video_id;
    if (typeof video === "string") {
      onIdentity?.(video === id);
      if (video !== id) return;
    }
    const state = message.info?.playerState;
    if (typeof state === "number") onState?.(state);
    const seconds = message.info?.currentTime;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 && seconds <= 31536000)
      return Math.floor(seconds);
  } catch { return; }
}

export function captureControls(root: HTMLElement, frame: HTMLIFrameElement, id: string,
    append: (entry:string)=>Promise<void>, drafts = new VideoDrafts(), scope?:Scope, key?:CaptureKey, readMoments?:()=>Promise<Moment[]>,
    addTranscript?:(seek:(seconds:number)=>void)=>void): () => void {
  const win = frame.ownerDocument.defaultView;
  if (!win) return () => {};
  const row = root.createDiv({cls:"ot-capture"});
  const at = row.createEl("input",{attr:{"aria-label":t("timestamp"),placeholder:"1:23"}});
  const grab = row.createEl("button",{text:t("capture")});
  registerCapture(scope,grab,key);
  const text = row.createEl("textarea",{cls:"ot-video-notes",attr:{"aria-label":t("videoNote"),placeholder:t("prompt"),rows:"6"}});
  const save = row.createEl("button",{text:t("saveNote"),cls:"mod-cta"});
  const status = row.createEl("small",{text:t("start"),attr:{role:"status"}});
  const binding = drafts.bind(id,at,text);
  if (at.value || text.value) status.textContent = drafts.enabled ? t("restored") : t("session");
  showDraftReview(row,drafts,id);
  let differentVideo = false, paused = false;
  // The cross-origin player can repaint a seek before posting its new time.
  // Keep the button label stable and allow queued updates to arrive when
  // the pointer or keyboard focus returns from the frame.
  let buffering = false, settleUntil = 0;
  const settle = () => { settleUntil = win.performance.now() + 450; };
  let pending: number | undefined;
  let onPosition: (()=>void) | undefined;
  const cancelPending = () => {
    if (pending === undefined) return;
    win.clearTimeout(pending);
    pending = undefined;
    onPosition = undefined;
    grab.disabled = save.disabled = false;
  };
  at.oninput = text.oninput = () => {
    if (pending !== undefined) {
      cancelPending();
      status.textContent = t("cancel");
    }
    binding.update();
  };
  let latest: number | undefined, received = 0;
  let timer: number | undefined;
  const stop = () => win.clearInterval(timer);
  const listen = () => {
    cancelPending();
    buffering = false;
    paused = false;
    latest = undefined;
    stop();
    let tries = 0;
    timer = win.setInterval(() => {
      frame.contentWindow?.postMessage(JSON.stringify({event:"listening",id:1,channel:"widget"}),origin);
      if (++tries >= 12) stop();
    },400);
  };
  const seek = (seconds:number)=>{
    if (differentVideo || !frame.contentWindow || latest===undefined) {
      status.textContent=t("startOriginal");
      return;
    }
    cancelPending();
    latest=undefined;
    settle();
    frame.contentWindow.postMessage(JSON.stringify({event:"command",func:"seekTo",args:[seconds,true]}),origin);
    status.textContent=t("seek").replace("{time}",clock(seconds));
  };
  const refreshMoments = readMoments && momentPanel(root,readMoments,seek);
  addTranscript?.(seek);
  const receive = (event:MessageEvent) => {
    const time = playbackTime(event,frame.contentWindow,id,matches=>{
      if (matches === !differentVideo) return;
      cancelPending();
      differentVideo = !matches;
      buffering = false;
      paused = false;
      latest = undefined;
      status.textContent = matches ? t("original") :
        t("switched");
    },state=>{
      // A paused iframe stops sending ticks. Only retain a position supplied
      // with or after the pause. Discard it when buffering or resuming.
      if (differentVideo) return;
      buffering = state === 3;
      paused = state === 2;
      latest = undefined;
    });
    if (differentVideo || buffering || time === undefined) return;
    stop();
    latest = time;
    received = win.performance.now();
    onPosition?.();
  };
  win.addEventListener("message",receive);
  frame.addEventListener("load",listen);
  frame.addEventListener("pointerleave",settle);
  frame.addEventListener("blur",settle);
  const capture = () => {
    if (differentVideo) {
      status.textContent = t("returnVideo");
      return;
    }
    if (buffering || win.performance.now() < settleUntil) {
      status.textContent = t("waiting");
      return;
    }
    if (latest === undefined || (!paused && win.performance.now()-received > 1500)) {
      status.textContent = t("noTime");
      at.focus();
      return;
    }
    at.value = clock(latest);
    binding.update();
    status.textContent = t("captured");
    text.focus();
  };
  grab.onclick = () => {
    const now = win.performance.now();
    // A paused seek can arrive late, even without a frame blur. Give the
    // player time to replace an old sample, but allow an unchanged pause.
    const waitForPosition = buffering || (paused && (now - received > 450 || latest === undefined));
    const delay = waitForPosition ? 1500 : settleUntil - now;
    if (delay <= 0 || differentVideo) return capture();
    const draft = drafts.get(id);
    grab.disabled = save.disabled = true;
    status.textContent = t("checking");
    const finish = () => {
      cancelPending();
      if (draft === drafts.get(id)) capture();
      else status.textContent = t("cancel");
    };
    pending = win.setTimeout(finish,Math.ceil(delay));
    if (waitForPosition) {
      const previous = latest;
      onPosition = () => {
        if (latest === previous) return;
        onPosition = undefined;
        win.clearTimeout(pending);
        pending = win.setTimeout(finish,Math.max(100, Math.ceil(settleUntil - win.performance.now())));
      };
    }
  };
  save.onclick = async () => {
    if (save.disabled || !(at.value.trim() || text.value.trim())) return;
    // Disabling a focused textarea blurs it. Keep the selection and avoid
    // moving focus back if the user switches panes during a slow write.
    if (frame.ownerDocument.activeElement===save) text.focus();
    save.disabled = at.readOnly = text.readOnly = grab.disabled = true;
    try {
      binding.update();
      await drafts.save(id,append);
      refreshMoments?.();
      status.textContent = (at.value || text.value) ? t("edits") : t("saved");
    } catch (error) {
      new Notice(error instanceof Error ? error.message : t("saveError"));
    } finally { save.disabled = at.readOnly = text.readOnly = grab.disabled = false; }
  };
  text.onkeydown = e => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && !e.isComposing && e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) save.click();
    }
  };
  return () => {
    stop();
    cancelPending();
    binding.detach();
    frame.removeEventListener("load",listen);
    frame.removeEventListener("pointerleave",settle);
    frame.removeEventListener("blur",settle);
    win.removeEventListener("message",receive);
  };
}
