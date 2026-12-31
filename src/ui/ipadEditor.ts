import { Platform } from "obsidian";

/**
 * Detects iPadOS environments, including iPadOS 13+ desktop-class WKWebView
 * ("Macintosh" with multi-touch points) and Obsidian iOS tablet hosts,
 * while excluding desktop macOS and iPhone handsets.
 */
export function isIpadEnvironment(win?: Window | null): boolean {
  const nav =
    win?.navigator ??
    (typeof navigator !== "undefined" ? navigator : undefined);
  const ua = typeof nav?.userAgent === "string" ? nav.userAgent : "";
  const touchPoints =
    typeof nav?.maxTouchPoints === "number" ? nav.maxTouchPoints : 0;

  if (/\biPhone\b|\biPod\b/i.test(ua)) return false;
  if (/\biPad\b/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && touchPoints > 1) {
    return true;
  }

  const hostPlatform = Platform as unknown as Record<string, unknown>;
  if (hostPlatform.isIosApp) {
    if (hostPlatform.isPhone === true) return false;
    return true;
  }
  return false;
}

/**
 * Computes the minimal scroll offset adjustment needed to keep [targetTop, targetBottom]
 * visible inside [viewTop, viewBottom] above an onscreen software keyboard.
 */
export function scrollDelta(
  targetTop: number,
  targetBottom: number,
  viewTop: number,
  viewBottom: number,
): number {
  if (viewBottom <= viewTop) return 0;
  if (targetBottom - targetTop > viewBottom - viewTop || targetTop < viewTop) {
    return targetTop - viewTop;
  }
  return Math.max(0, targetBottom - viewBottom);
}

function setCoveredCssVar(container: HTMLElement, value: string): void {
  const withProps = container as HTMLElement & {
    setCssProps?: (props: Record<string, string>) => void;
  };
  if (typeof withProps.setCssProps === "function") {
    withProps.setCssProps({ "--ot-covered": value });
  } else if (container.style) {
    if (value) container.style.setProperty("--ot-covered", value);
    else container.style.removeProperty("--ot-covered");
  }
}

/**
 * Manages iPadOS software keyboard overlap (--ot-covered, .ot-keyboard-overlap),
 * compact landscape/Split View height (.ot-short-editor), and scroll positioning
 * so timestamp, note editor, Capture time, and Save note stay reachable by touch.
 */
export function ipadEditor(editor: HTMLElement): () => void {
  const doc = editor?.ownerDocument;
  const win = doc?.defaultView;
  const container =
    typeof editor?.closest === "function"
      ? editor.closest<HTMLElement>(".modal-content")
      : null;
  if (!doc || !win || !container) return () => {};

  const viewport = win.visualViewport;
  let frameId: number | undefined;

  const update = () => {
    frameId = undefined;
    const active = doc.activeElement as HTMLElement | null;
    if (editor.isConnected === false) return;

    const rect = container.getBoundingClientRect();
    const offsetTop = viewport?.offsetTop ?? 0;
    const viewportHeight = viewport?.height ?? win.innerHeight;
    const visibleTop = Math.max(rect.top, offsetTop) + 8;
    const visibleBottom = Math.min(rect.bottom, offsetTop + viewportHeight) - 8;
    if (visibleBottom <= visibleTop) return;

    const covered = Math.max(0, Math.ceil(rect.bottom - visibleBottom - 8));
    container.classList.toggle("ot-keyboard-overlap", covered > 0);
    setCoveredCssVar(container, `${covered}px`);

    if (!active || typeof editor.contains !== "function" || !editor.contains(active)) {
      return;
    }
    editor.classList.toggle("ot-short-editor", visibleBottom - visibleTop < 250);

    const input = editor.querySelector<HTMLElement>("input");
    const textarea = editor.querySelector<HTMLElement>("textarea");
    const saveBtn = editor.querySelector<HTMLElement>(".mod-cta");
    if (!input || !textarea || !saveBtn) return;

    const groupTop = input.getBoundingClientRect().top;
    const lectureBtn = editor.querySelector<HTMLElement>(".ot-lecture");
    const groupBottom = Math.max(
      textarea.getBoundingClientRect().bottom,
      saveBtn.getBoundingClientRect().bottom,
      lectureBtn?.getBoundingClientRect().bottom ?? 0,
    );
    const activeRect = active.getBoundingClientRect();
    const delta =
      groupBottom - groupTop <= visibleBottom - visibleTop
        ? scrollDelta(groupTop, groupBottom, visibleTop, visibleBottom)
        : scrollDelta(activeRect.top, activeRect.bottom, visibleTop, visibleBottom);
    if (delta) {
      container.scrollTop += delta;
    }
  };

  const schedule = () => {
    if (frameId !== undefined) return;
    if (typeof win.requestAnimationFrame === "function") {
      frameId = win.requestAnimationFrame(update);
    } else {
      update();
    }
  };

  editor.addEventListener("focusin", schedule);
  win.addEventListener("resize", schedule);
  viewport?.addEventListener("resize", schedule);
  viewport?.addEventListener("scroll", schedule);

  return () => {
    if (frameId !== undefined && typeof win.cancelAnimationFrame === "function") {
      win.cancelAnimationFrame(frameId);
    }
    container.classList.remove("ot-keyboard-overlap");
    editor.classList.remove("ot-short-editor");
    setCoveredCssVar(container, "");
    editor.removeEventListener("focusin", schedule);
    win.removeEventListener("resize", schedule);
    viewport?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("scroll", schedule);
  };
}

/**
 * Dismisses the software keyboard after a touch search/form submission on iPad
 * without interfering with desktop keyboard navigation.
 */
export function dismissTouchKeyboard(target: HTMLElement | null | undefined): void {
  if (!target) return;
  const win = target.ownerDocument?.defaultView;
  if (isIpadEnvironment(win) && typeof target.blur === "function") {
    target.blur();
  }
}
