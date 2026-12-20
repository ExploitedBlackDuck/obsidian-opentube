import { t } from "./i18n";
import type { VideoDrafts } from "../services/drafts";

export function showDraftReview(root:HTMLElement,drafts:VideoDrafts,id:string) {
  if (!drafts.needsReview(id)) return;
  const panel=root.createDiv();
  panel.createEl("p",{text:t("interrupted")});
  const unlock=panel.createEl("button",{text:t("unlock")});
  unlock.onclick=()=>{
    drafts.review(id);
    panel.remove();
  };
}
