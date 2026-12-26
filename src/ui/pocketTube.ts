import { Notice } from "obsidian";
import { importPocketTube, pocketLimit, previewPocketTube } from "../storage/pocketTube";
import type { OpenTubeStore } from "../storage/store";
import { getChannelCollectionIds } from "../types/models";
import { formatMessage, t } from "./i18n";

export function pocketTubePanel(root:HTMLElement, store:OpenTubeStore) {
  const panel = root.createEl("details",{cls:"ot-pocket-import"});
  panel.createEl("summary",{text:t("ptTitle")});
  panel.createEl("p",{text:t("ptHelp")});
  const input = panel.createEl("input",{type:"file",attr:{accept:".json","aria-label":t("ptFile")}});
  const status = panel.createEl("p",{attr:{role:"status"}});
  const examples = panel.createEl("ul");
  const save = panel.createEl("button",{text:t("ptSave"),cls:"mod-cta"});
  let plan: ReturnType<typeof previewPocketTube> | undefined;
  let generation=0;
  let saving=false;
  save.disabled=true;
  input.onchange=()=>{
    if (saving) return;
    const token=++generation;
    plan=undefined;
    examples.empty();
    save.disabled=true;
    const file=input.files?.[0];
    if (!file) {status.setText("");return;}
    if (file.size>pocketLimit) {status.setText(t("ptLarge"));return;}
    status.setText(t("ptReading"));
    void file.text().then(raw=>{
      if (token!==generation) return;
      const preview=previewPocketTube(store,raw);
      status.setText(formatMessage("ptPreview",{
        channels:preview.newChannels,groups:preview.newCollections,existing:preview.existing,
        repeats:preview.repeated,skipped:preview.skipped
      }));
      const {collections,channels}=preview.incoming;
      const counts=new Map<string,number>();
      for (const ch of Object.values(channels)) {
        for (const cid of getChannelCollectionIds(ch, collections)) {
          counts.set(cid,(counts.get(cid) ?? 0)+1);
        }
      }
      for (const c of Object.values(collections)) {
        let path=c.name;
        let parent=c.parentId;
        while (parent) {
          path=collections[parent].name+" / "+path;
          parent=collections[parent].parentId;
        }
        examples.createEl("li",{text:path+" ("+(counts.get(c.id) ?? 0)+")"});
      }
      plan=preview;
      save.disabled=!preview.newChannels && !preview.newCollections;
    }).catch(()=>{
      if (token===generation) status.setText(t("ptInvalid"));
    });
  };
  save.onclick=()=>{
    if (saving || !plan || save.disabled) return;
    saving=save.disabled=input.disabled=true;
    const reviewed=plan;
    plan=undefined;
    void importPocketTube(store,reviewed).then(result=>{
      const text=store.hasSaveError ? t("ptRetry") : formatMessage("ptDone",{
        channels:result.channelsAdded,groups:result.collectionsAdded
      });
      status.setText(text);
      new Notice(text);
    }).catch(()=>status.setText(t("ptFailed"))).finally(()=>{
      input.value="";
      examples.empty();
      saving=input.disabled=false;
    });
  };
}
