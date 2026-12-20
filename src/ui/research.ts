import { actionMessage, t } from "./i18n";
import { Notice } from "obsidian";
import { citation } from "../services/research";

export function researchTools(root:HTMLElement, notes:HTMLTextAreaElement,update:()=>void) {
  const box=root.createEl("details",{cls:"ot-research"});
  box.createEl("summary",{text:t("citations")});
  box.createEl("p",{text:t("citeHelp")});
  const key=box.createEl("input",{attr:{"aria-label":t("citeKey"),placeholder:"@smith2026"}});
  for (const format of ["pandoc","bare"] as const) {
    box.createEl("button",{text:format==="bare"?t("bare"):t("pandoc")}).onclick=()=>{
      try {
        const reference=citation(key.value,format);
        notes.value+=(notes.value ? " " : "")+reference;
        // The enclosing note supplies the timestamp when saved.
        update();
        notes.focus();
      } catch(e) {new Notice(actionMessage(e));}
    };
  }
}
