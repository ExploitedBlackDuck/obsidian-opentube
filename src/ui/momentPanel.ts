import { t } from "./i18n";
import { dismissTouchKeyboard } from "./ipadEditor";
import type { Moment } from "../services/moments";
import { clock } from "../services/videoFormat";

function matchNumberBoundary(haystack: string, needle: string): number {
  let idx = haystack.indexOf(needle);
  while (idx >= 0) {
    const digitBefore =
      /[0-9]/.test(needle[0] ?? "") && idx > 0 && /[0-9]/.test(haystack.charAt(idx - 1));
    const digitAfter =
      /[0-9]/.test(needle[needle.length - 1] ?? "") &&
      /[0-9]/.test(haystack.charAt(idx + needle.length));
    if (!digitBefore && !digitAfter) return idx;
    idx = haystack.indexOf(needle, idx + 1);
  }
  return -1;
}

export function filterMoments(moments: readonly Moment[], rawQuery: string): Moment[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...moments];
  const tokens = new Set(query.split(/\s+/));
  let exactSeconds: number | undefined;
  for (const token of tokens) {
    if (!/^(?:\d{1,4}:[0-5]\d:|\d{1,5}:)[0-5]\d$/.test(token)) continue;
    const secs = token.split(":").reduce((acc, part) => acc * 60 + Number(part), 0);
    if (exactSeconds !== undefined && exactSeconds !== secs) return [];
    exactSeconds = secs;
    tokens.delete(token);
  }

  const matched: Moment[] = [];
  for (const moment of moments) {
    if (exactSeconds !== undefined && exactSeconds !== moment.seconds) continue;
    const label = moment.label.toLowerCase();
    const formatted = clock(moment.seconds);
    const remaining = [...tokens].filter(
      (tok) => matchNumberBoundary(label, tok) < 0 && matchNumberBoundary(formatted, tok) < 0,
    );
    if (remaining.length === 0) {
      matched.push(moment);
    }
  }
  return matched;
}

export function momentPanel(
  root: HTMLElement,
  read: () => Promise<Moment[]>,
  seek: (seconds: number) => void,
) {
  const panel = root.createEl("details", { cls: "ot-moments" });
  const title = panel.createEl("summary", {
    text: t("moments"),
    attr: { "aria-live": "polite", "aria-atomic": "true" },
  });
  const search = panel.createEl("input", {
    type: "search",
    attr: {
      "aria-label": t("findMoments"),
      placeholder: t("findMoments"),
      maxlength: "250",
    },
  });
  search.onkeydown = (evt: KeyboardEvent) => {
    if (evt.key === "Enter") {
      evt.preventDefault();
      dismissTouchKeyboard(search);
    }
  };
  const list = panel.createDiv();
  let request = 0;
  let allMoments: Moment[] = [];

  const renderList = () => {
    const query = (search.value || "").trim().toLowerCase();
    const filtered = filterMoments(allMoments, query);
    title.setText(
      t("moments") + " (" + filtered.length + (query ? " / " + allMoments.length : "") + ")",
    );
    list.empty();
    list.scrollTop = 0;
    if (!filtered.length) {
      list.setText(query ? t("noMatches") : t("emptyMoments"));
    }
    let offset = 0;
    const more = (focusFirst = false) => {
      let firstAdded: HTMLButtonElement | undefined;
      for (const { seconds, label } of filtered.slice(offset, offset + 40)) {
        const button = list.createEl("button", {
          text: clock(seconds) + (label ? " · " + label : ""),
        });
        firstAdded ??= button;
        button.onclick = () => seek(seconds);
      }
      offset += 40;
      if (offset < filtered.length) {
        const next = list.createEl("button", { text: t("moreMoments") });
        next.onclick = () => {
          next.remove();
          more(true);
        };
      }
      if (focusFirst) {
        firstAdded?.focus?.();
      }
    };
    more();
  };

  const refresh = async () => {
    const current = ++request;
    allMoments = [];
    search.oninput = null;
    if (!panel.open) {
      list.empty?.();
      return;
    }
    list.setText(t("readNote"));
    try {
      const moments = await read();
      if (current !== request || !panel.isConnected) return;
      allMoments = moments;
      search.oninput = renderList;
      renderList();
    } catch {
      if (current === request) list.setText(t("readError"));
    }
  };
  panel.ontoggle = () => {
    void refresh();
  };
  return () => {
    if (panel.open) void refresh();
  };
}
