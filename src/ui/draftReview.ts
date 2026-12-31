import { t } from "./i18n";
import type { VideoDrafts } from "../services/drafts";
import { timestampNote } from "../services/noteService";

export function showDraftReview(
  root: HTMLElement,
  drafts: VideoDrafts,
  id: string,
  checkEntry?: (entry: string) => Promise<boolean>,
): () => void {
  let panel: HTMLElement | undefined;
  let statusEl: HTMLElement | undefined;

  const sync = () => {
    statusEl?.setText?.("");
    if (!drafts.needsReview(id)) {
      panel?.remove?.();
      panel = undefined;
      statusEl = undefined;
      return;
    }
    if (panel) return;
    panel = root.createDiv({ cls: "ot-draft-review" });
    panel.createEl("p", { text: t("interrupted") });
    if (checkEntry) {
      const checkBtn = panel.createEl("button", { text: t("checkEntry") });
      statusEl = panel.createEl("p", { attr: { role: "status" } });
      checkBtn.onclick = async () => {
        const snapshot = drafts.get(id);
        checkBtn.disabled = true;
        let resultText: string;
        try {
          const found = await checkEntry(timestampNote(id, snapshot.time, snapshot.text));
          resultText = t(found ? "entryFound" : "entryMissing");
        } catch {
          resultText = t("checkFailed");
        }
        checkBtn.disabled = false;
        if (checkBtn.isConnected !== false && snapshot === drafts.get(id)) {
          statusEl?.setText?.(resultText);
        }
      };
    }
    const unlock = panel.createEl("button", { text: t("unlock") });
    unlock.onclick = () => {
      drafts.review(id);
      sync();
    };
  };

  sync();
  return sync;
}
