import { t } from "./i18n";
import type { Moment } from "../services/moments";
import { clock } from "../services/videoFormat";

export function momentPanel(root:HTMLElement,read:()=>Promise<Moment[]>,seek:(seconds:number)=>void) {
  const panel=root.createEl("details",{cls:"ot-moments"});
  const title=panel.createEl("summary",{text:t("moments")});
  const list=panel.createDiv();
  let request=0;
  const refresh=async()=>{
    const current=++request;
    if (!panel.open) return;
    list.setText(t("readNote"));
    try {
      const moments=await read();
      if (current!==request || !panel.isConnected) return;
      title.setText(t("moments")+" ("+moments.length+")");
      list.empty();
      if (!moments.length) list.setText(t("emptyMoments"));
      let offset=0;
      const more=()=>{
        for (const {seconds,label} of moments.slice(offset,offset+40)) {
          const button=list.createEl("button",{text:clock(seconds)+(label ? " · "+label : "")});
          button.onclick=()=>seek(seconds);
        }
        offset+=40;
        if (offset<moments.length) {
          const next=list.createEl("button",{text:t("moreMoments")});
          next.onclick=()=>{next.remove();more();};
        }
      };
      more();
    } catch {
      if (current===request) list.setText(t("readError"));
    }
  };
  panel.ontoggle=()=>{void refresh();};
  return ()=>{if (panel.open) void refresh();};
}
