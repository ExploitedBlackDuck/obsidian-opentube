import { Modal } from "obsidian";
import type { ClippedTranscript } from "../services/clipperTranscript";
import { clock } from "../services/videoFormat";
import { listenForPlaybackMessages, playbackTime } from "./capture";

const playerOrigin = "https://www.youtube-nocookie.com";
const seekTimeoutMs = 30_000;

export class ClipperPlayback extends Modal {
  private cleanup?: () => void;

  constructor(app: Modal["app"], private readonly clip: ClippedTranscript, private readonly closed: () => void) {
    super(app);
  }

  openForNote(source: Document): void {
    if (!source.defaultView || source.defaultView.closed) throw new Error("The note window is closed.");
    if (typeof activeDocument !== "undefined" && activeDocument !== source) {
      this.shouldRestoreSelection = false;
    }
    this.open();
    if (this.containerEl.ownerDocument !== source) {
      source.body.appendChild(this.containerEl);
      source.defaultView?.focus();
    }
    this.mount();
  }

  private mount(): void {
    this.titleEl.setText(this.clip.title);
    this.modalEl.addClass("opentube-player");
    const playback = this.contentEl.createDiv({ cls: "ot-playback-body" });
    const frame = playback.createEl("iframe", {
      attr: {
        title: this.clip.title,
        referrerpolicy: "strict-origin-when-cross-origin",
        allow: "autoplay; encrypted-media; picture-in-picture; fullscreen",
        allowfullscreen: "",
      },
    });
    const status = playback.createEl("p", { attr: { role: "status" } });
    const win = frame.ownerDocument.defaultView;
    let matchesVideo = false;
    let state: number | undefined;
    let hasPosition = false;
    let lastPosition: number | undefined;
    let queuedSeek: number | undefined;
    let requestedSeek: number | undefined;
    let listener: number | undefined;
    let seekTimeout: number | undefined;
    let askedToPlay = false;

    const post = (message: object) => frame.contentWindow?.postMessage(JSON.stringify(message), playerOrigin);
    const stopListening = () => {
      win?.clearInterval(listener);
      listener = undefined;
    };
    const clearSeekTimeout = () => {
      win?.clearTimeout(seekTimeout);
      seekTimeout = undefined;
    };
    const seekWhenReady = () => {
      if (!matchesVideo || !hasPosition || queuedSeek === undefined) return;
      if (state !== 1 && state !== 2 && state !== 3) {
        if (!askedToPlay) {
          askedToPlay = true;
          post({ event: "command", func: "playVideo", args: [] });
        }
        status.setText("Start the video to seek to " + clock(queuedSeek));
        return;
      }
      const seconds = queuedSeek;
      queuedSeek = undefined;
      if (state === 2 && lastPosition !== undefined && Math.abs(lastPosition - seconds) <= 1) {
        status.setText("At " + clock(seconds));
        clearSeekTimeout();
        return;
      }
      requestedSeek = seconds;
      lastPosition = undefined;
      post({ event: "command", func: "seekTo", args: [seconds, true] });
      status.setText("Seeking to " + clock(seconds));
    };
    const receive = (event: MessageEvent) => {
      const seconds = playbackTime(event, frame.contentWindow, this.clip.id, matches => {
        matchesVideo = matches;
        if (!matches) {
          state = undefined;
          hasPosition = false;
          lastPosition = undefined;
          queuedSeek = undefined;
          requestedSeek = undefined;
          askedToPlay = false;
          clearSeekTimeout();
          status.setText("The player switched to a different video.");
        }
      }, nextState => {
        if (matchesVideo) state = nextState;
      });
      if (!matchesVideo) return;
      if (seconds !== undefined) {
        hasPosition = true;
        lastPosition = seconds;
        stopListening();
        if (requestedSeek !== undefined && Math.abs(seconds - requestedSeek) <= 1) {
          status.setText("At " + clock(requestedSeek));
          requestedSeek = undefined;
          clearSeekTimeout();
        }
      }
      seekWhenReady();
    };
    const listen = () => {
      stopListening();
      if (!win) return;
      const ping = () => post({ event: "listening", id: 1, channel: "widget" });
      ping();
      let attempts = 0;
      listener = win.setInterval(() => {
        ping();
        if (++attempts >= 75) stopListening();
      }, 400);
    };
    const loaded = () => {
      if (requestedSeek !== undefined) {
        queuedSeek = requestedSeek;
        status.setText("Waiting to seek to " + clock(queuedSeek));
      }
      requestedSeek = undefined;
      matchesVideo = false;
      state = undefined;
      hasPosition = false;
      lastPosition = undefined;
      askedToPlay = false;
      listen();
    };

    const closeWithWindow = () => this.close();
    win?.addEventListener("pagehide", closeWithWindow);
    const removePlaybackListener = listenForPlaybackMessages(win, receive);
    frame.addEventListener("load", loaded);
    frame.src = playerOrigin + "/embed/" + encodeURIComponent(this.clip.id) + "?enablejsapi=1";
    listen();

    const seek = (seconds: number) => {
      const time = clock(seconds);
      queuedSeek = seconds;
      requestedSeek = undefined;
      askedToPlay = false;
      clearSeekTimeout();
      seekTimeout = win?.setTimeout(() => {
        queuedSeek = undefined;
        requestedSeek = undefined;
        seekTimeout = undefined;
        status.setText("Could not seek to " + time + ". Start the video and try again.");
      }, seekTimeoutMs);
      status.setText("Waiting to seek to " + time);
      if (!matchesVideo || !hasPosition) listen();
      seekWhenReady();
    };

    const results = this.contentEl.createDiv({ cls: "ot-tr-results" });
    let transcript: HTMLElement = results;
    if (this.clip.sections?.length) {
      results.createEl("h3", { text: "Sections" });
      for (const section of this.clip.sections) {
        const start = clock(section.seconds);
        const range = section.end === undefined ? start : start + "–" + clock(section.end);
        results.createEl("button", {
          cls: "ot-clipper-section",
          text: range + " · " + section.text,
          attr: { type: "button", "aria-label": "Seek to " + start + ", " + section.text },
        }).onclick = () => seek(section.seconds);
      }
      if (this.clip.cues.length) {
        transcript = results.createEl("details");
        transcript.createEl("summary", { text: "Transcript (" + this.clip.cues.length + ")" });
      }
    }
    for (const cue of this.clip.cues) {
      const row = transcript.createDiv({ cls: "ot-tr-item" });
      const time = clock(cue.seconds);
      row.createEl("button", {
        text: time, attr: { type: "button", "aria-label": "Seek to " + time },
      }).onclick = () => seek(cue.seconds);
      row.createSpan({ text: cue.text });
    }
    this.cleanup = () => {
      clearSeekTimeout();
      stopListening();
      removePlaybackListener();
      win?.removeEventListener("pagehide", closeWithWindow);
      frame.removeEventListener("load", loaded);
    };
  }

  onClose(): void {
    this.cleanup?.();
    this.cleanup = undefined;
    this.contentEl.empty();
    this.closed();
  }
}
