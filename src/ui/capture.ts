import { t } from "./i18n";
import { ipadEditor } from "./ipadEditor";
import { momentPanel } from "./momentPanel";
import type { Moment } from "../services/moments";
import { registerCapture, type CaptureKey } from "./captureShortcut";
import { showDraftReview } from "./draftReview";
import { Notice, type Scope } from "obsidian";
import { VideoDrafts } from "../services/drafts";
import { clock } from "../services/videoFormat";

const origin = "https://www.youtube-nocookie.com";

// An iframe in an Obsidian pop-out can reply to the main window's
// JavaScript context. Callers still validate the iframe and origin.
export function listenForPlaybackMessages(win: Window | null, receive: (event: MessageEvent) => void): () => void {
  const targets = new Set([win, typeof window === "undefined" ? undefined : window]);
  for (const target of targets) target?.addEventListener?.("message", receive);
  return () => {
    for (const target of targets) target?.removeEventListener?.("message", receive);
  };
}

// The iframe protocol is best effort. Never load a remote script in Obsidian.
export function playbackTime(
  event: MessageEvent,
  frame: Window | null,
  id: string,
  onIdentity?: (matches: boolean) => void,
  onState?: (state: number) => void,
): number | undefined {
  if (
    !frame ||
    event.source !== frame ||
    event.origin !== origin ||
    typeof event.data !== "string" ||
    event.data.length > 128000
  ) {
    return;
  }
  try {
    const message = JSON.parse(event.data) as {
      event?: string;
      info?: { playerState?: number; currentTime?: number; videoData?: { video_id?: string } };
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
    if (
      typeof seconds === "number" &&
      Number.isFinite(seconds) &&
      seconds >= 0 &&
      seconds <= 31536000
    ) {
      return Math.floor(seconds);
    }
  } catch {
    return;
  }
}

export function captureControls(
  root: HTMLElement,
  frame: HTMLIFrameElement,
  id: string,
  append: (entry: string) => Promise<void>,
  drafts = new VideoDrafts(),
  scope?: Scope,
  key?: CaptureKey,
  readMoments?: () => Promise<Moment[]>,
  addTranscript?: (seek: (seconds: number) => void, saved: () => void) => void,
  checkEntry?: (entry: string) => Promise<boolean>,
  onStamp?: (seconds?:number)=>void,
  onSaved?: ()=>void,
): () => void {
  const doc = frame.ownerDocument;
  const win = doc?.defaultView;
  if (!win) return () => {};

  const row = root.createDiv({ cls: "ot-capture ot-ipad-editor" });
  const at = row.createEl("input", { attr: { "aria-label": t("timestamp"), placeholder: "1:23" } });
  const grab = row.createEl("button", { text: t("capture") });
  registerCapture(scope, grab, key);
  const text = row.createEl("textarea", {
    cls: "ot-video-notes",
    attr: { "aria-label": t("videoNote"), placeholder: t("prompt"), rows: "6" },
  });
  const save = row.createEl("button", { text: t("saveNote"), cls: "mod-cta" });
  const status = row.createEl("small", { text: t("start"), attr: { role: "status" } });
  const lecture = row.createEl("button", {
    type: "button",
    cls: "ot-lecture",
    text: t("lecture"),
  });
  const prompts = [t("ideaPrompt"), t("examplePrompt"), t("questionPrompt")].map(
    (label) => `**${label}** `,
  );

  const detachIpad = ipadEditor(row);
  const binding = drafts.bind(id, at, text);
  if (at.value || text.value) status.textContent = drafts.enabled ? t("restored") : t("session");
  const syncReview = showDraftReview(row, drafts, id, checkEntry);

  let differentVideo = false;
  let paused = false;
  // The cross-origin player can repaint a seek before posting its new time.
  // Keep the button label stable and allow queued updates to arrive when
  // the pointer, touch, or keyboard focus returns from the frame.
  let buffering = false;
  let settleUntil = 0;
  const settle = () => {
    settleUntil = win.performance.now() + 450;
  };

  let pending: number | undefined;
  let onPosition: (() => void) | undefined;
  const cancelPending = () => {
    if (pending === undefined) return;
    win.clearTimeout(pending);
    pending = undefined;
    onPosition = undefined;
    grab.disabled = save.disabled = false;
  };

  const previewTime=()=>{
    const stamp=at.value.trim();
    onStamp?.(/^(?:\d{1,4}:[0-5]\d:[0-5]\d|\d{1,5}:[0-5]\d)$/.test(stamp)
      ? stamp.split(":").reduce((n,x)=>60*n+Number(x),0) : undefined);
  };
  at.oninput = text.oninput = (event) => {
    if (event?.target===at) previewTime();
    if (pending !== undefined) {
      cancelPending();
      status.textContent = t("cancel");
    }
    binding.update();
    syncReview();
  };

  lecture.onclick = () => {
    if (text.readOnly || save.disabled || drafts.needsReview(id)) return;
    const head = prompts[0].trim();
    if (!text.value.includes(head)) {
      const prefix = text.value ? `${text.value}\n\n` : "";
      text.value = prefix + prompts.join("\n\n");
      binding.update();
      syncReview();
    }
    const endOfHead = text.value.indexOf(head) + head.length;
    const cursor = endOfHead + (text.value[endOfHead] === " " ? 1 : 0);
    text.focus();
    text.setSelectionRange?.(cursor, cursor);
  };

  let latest: number | undefined;
  let received = 0;
  let staleBeforeSeek: number | undefined;
  let seekGuardUntil = 0;
  let timer: number | undefined;
  const stop = () => win.clearInterval(timer);

  let hidden = Boolean(doc.hidden);
  const resetPlayerState = () => {
    if (pending !== undefined) {
      status.textContent = t("cancel");
    }
    cancelPending();
    buffering = false;
    paused = false;
    latest = undefined;
    staleBeforeSeek = undefined;
    seekGuardUntil = 0;
    stop();
    settleUntil = 0;
  };

  const listen = () => {
    resetPlayerState();
    if (hidden) return;
    let tries = 0;
    timer = win.setInterval(() => {
      frame.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
        origin,
      );
      if (++tries >= 12) stop();
    }, 400);
  };

  const seek = (seconds: number) => {
    if (differentVideo || !frame.contentWindow || latest === undefined) {
      status.textContent = t("startOriginal");
      return;
    }
    const previous = latest;
    cancelPending();
    latest = undefined;
    if (Math.abs(seconds - previous) > 1) {
      staleBeforeSeek = previous;
      seekGuardUntil = win.performance.now() + 1500;
    } else {
      staleBeforeSeek = undefined;
      seekGuardUntil = 0;
    }
    settle();
    frame.contentWindow.postMessage(
      JSON.stringify({ event: "command", func: "seekTo", args: [seconds, true] }),
      origin,
    );
    onStamp?.(seconds);
    status.textContent = t("seek").replace("{time}", clock(seconds));
  };

  const refreshMoments = readMoments && momentPanel(root, readMoments, seek);
  addTranscript?.(seek,()=>{refreshMoments?.();onSaved?.();});
  if (at.value) previewTime();

  const receive = (event: MessageEvent) => {
    if (hidden) return;
    const time = playbackTime(
      event,
      frame.contentWindow,
      id,
      (matches) => {
        if (matches === !differentVideo) return;
        cancelPending();
        differentVideo = !matches;
        buffering = false;
        paused = false;
        latest = undefined;
        staleBeforeSeek = undefined;
        seekGuardUntil = 0;
        status.textContent = matches ? t("original") : t("switched");
      },
      (state) => {
        // A paused iframe stops sending ticks. Only retain a position supplied
        // with or after the pause. Discard it when buffering or resuming.
        if (differentVideo) return;
        buffering = state === 3;
        paused = state === 2;
        latest = undefined;
        // A buffering event doesn't confirm a seek. Keep rejecting the old
        // position until the new sample arrives or the guard expires.
      },
    );
    if (differentVideo || buffering || time === undefined) return;
    const now = win.performance.now();
    if (staleBeforeSeek !== undefined && now < seekGuardUntil) {
      if (time === staleBeforeSeek) return;
      staleBeforeSeek = undefined;
      seekGuardUntil = 0;
    }
    stop();
    latest = time;
    received = now;
    onPosition?.();
  };

  const suspend = () => {
    // Flush any uncommitted touch/autocorrect draft edits before iPadOS suspends the app.
    binding.update();
    hidden = true;
    resetPlayerState();
  };
  const resume = () => {
    if (!hidden || doc.hidden) return;
    hidden = false;
    listen();
  };
  const onVisibility = () => {
    if (doc.hidden) suspend();
    else resume();
  };

  // On iPad touch screens, tapping out of the iframe onto Capture time may not emit
  // pointerleave on the iframe before tap handling. Settle when focus is still on the iframe.
  const onGrabPointerDown = () => {
    if (doc.activeElement === frame) settle();
  };
  grab.addEventListener?.("pointerdown", onGrabPointerDown);

  doc.addEventListener?.("visibilitychange", onVisibility);
  win.addEventListener("pagehide", suspend);
  win.addEventListener("pageshow", resume);
  // Keep "message" registered and removed last so single-slot test mocks bind receive.
  const removePlaybackListener = listenForPlaybackMessages(win, receive);
  frame.addEventListener("load", listen);
  frame.addEventListener("pointerleave", settle);
  frame.addEventListener("blur", settle);

  const capture = () => {
    if (differentVideo) {
      status.textContent = t("returnVideo");
      return;
    }
    if (buffering || win.performance.now() < settleUntil) {
      status.textContent = t("waiting");
      return;
    }
    if (latest === undefined || (!paused && win.performance.now() - received > 1500)) {
      status.textContent = t("noTime");
      at.focus();
      return;
    }
    at.value = clock(latest);
    onStamp?.(latest);
    binding.update();
    syncReview();
    status.textContent = t("captured");
    text.focus();
  };

  grab.onclick = () => {
    if (hidden || grab.disabled) return;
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
    pending = win.setTimeout(finish, Math.ceil(delay));
    if (waitForPosition) {
      const previous = latest;
      onPosition = () => {
        if (latest === previous) return;
        onPosition = undefined;
        win.clearTimeout(pending);
        pending = win.setTimeout(
          finish,
          Math.max(100, Math.ceil(settleUntil - win.performance.now())),
        );
      };
    }
  };

  save.onclick = async () => {
    if (save.disabled || !(at.value.trim() || text.value.trim())) return;
    if (
      text.value.trim() &&
      text.value
        .split("\n")
        .every((line) => !line.trim() || prompts.some((p) => p.trim() === line.trim()))
    ) {
      status.textContent = t("emptyLecture");
      text.focus();
      return;
    }
    // Disabling a focused textarea blurs it. Keep the selection and avoid
    // moving focus back if the user switches panes during a slow write.
    if (doc.activeElement === save) text.focus();
    save.disabled = at.readOnly = text.readOnly = grab.disabled = true;
    try {
      binding.update();
      await drafts.save(id, append);
      syncReview();
      refreshMoments?.();
      onSaved?.();
      status.textContent = at.value || text.value ? t("edits") : t("saved");
    } catch (error) {
      syncReview();
      new Notice(error instanceof Error ? error.message : t("saveError"));
    } finally {
      save.disabled = at.readOnly = text.readOnly = grab.disabled = false;
    }
  };

  text.onkeydown = (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      !e.shiftKey &&
      !e.altKey &&
      !e.isComposing &&
      e.key === "Enter"
    ) {
      e.preventDefault();
      if (!e.repeat) save.click();
    }
  };

  return () => {
    stop();
    cancelPending();
    detachIpad();
    binding.detach();
    grab.removeEventListener?.("pointerdown", onGrabPointerDown);
    frame.removeEventListener("load", listen);
    frame.removeEventListener("pointerleave", settle);
    frame.removeEventListener("blur", settle);
    doc.removeEventListener?.("visibilitychange", onVisibility);
    win.removeEventListener("pagehide", suspend);
    win.removeEventListener("pageshow", resume);
    removePlaybackListener();
  };
}
