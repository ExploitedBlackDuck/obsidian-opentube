import { t, formatMessage } from "./i18n";
import { captureLabel } from "./captureShortcut";
import { Modal, Notice, Setting, setIcon } from "obsidian";
import type OpenTubePlugin from "../main";
import { AddChannelModal, ImportExportModal } from "./modals";

// Render locally so the tour never contacts a video or image host.
export function firstNoteGuide(parent: HTMLElement) {
  const steps = parent.createEl("ol", {cls:"ot-first-use"});
  for (const [icon, label, hint] of [
    ["link", t("paste"), t("first")],
    ["play", t("play"), t("guidePlay")],
    ["file-pen", t("saveNote"), t("guideSave")],
  ] as const) {
    const step = steps.createEl("li");
    setIcon(step.createSpan({cls:"ot-step-icon", attr:{"aria-hidden":"true"}}), icon);
    const copy = step.createDiv();
    copy.createEl("strong", {text:label});
    copy.createDiv({text:hint});
  }
}

export function setup(plugin: OpenTubePlugin, onSaved?: () => void) {
  const modal = new Modal(plugin.app);
  const el = modal.contentEl;
  el.addClass("ot-tools");
  const prefs = plugin.store.getSettings();
  let auto = prefs.autoRefreshEnabled, images = prefs.loadRemoteThumbnails;
  const first = () => {
    el.empty();
    modal.titleEl.setText(t("setupConnection"));
    el.createEl("p",{text:t("setupIntro")});
    new Setting(el).setName(t("thumbnailChoice"))
      .setDesc(t("thumbnailHelp"))
      .addToggle(toggle => toggle.setValue(images).onChange(v => { images = v; }));
    new Setting(el).setName(t("autoRefresh"))
      .setDesc(formatMessage("setupAuto", {minutes:prefs.refreshIntervalMinutes}))
      .addToggle(toggle => toggle.setValue(auto).onChange(v => { auto = v; }));
    el.createEl("button",{text:t("next"),cls:"mod-cta"}).onclick = () => { second(); el.querySelector("button")?.focus(); };
  };
  const second = () => {
    el.empty();
    modal.titleEl.setText(t("setupReady"));
    firstNoteGuide(el);
    el.createEl("p",{text:(auto ? t("automatic") : t("manual")) + " · " + (images ? t("remote") : t("local"))});
    el.createEl("p",{text:t("setupConfirm")});
    el.createEl("button",{text:t("setupBack")}).onclick = () => { first(); el.querySelector("button")?.focus(); };
    const finish = (label:string, next:()=>void) => {
      el.createEl("button",{text:label}).onclick = async () => {
        await plugin.store.updateSettings({autoRefreshEnabled:auto, loadRemoteThumbnails:images});
        plugin.rescheduleAutoRefresh();
        onSaved?.();
        modal.close();
        next();
      };
    };
    finish(t("addChannel"), () => new AddChannelModal(plugin.app,plugin.store,plugin.channelResolver,plugin.refreshService).open());
    finish(t("importLibrary"), () => new ImportExportModal(plugin.app,plugin.store).open());
    finish(t("setupSave"), () => new Notice(plugin.store.hasSaveError ? t("unsaved") : t("setupSaved")));
  };
  first();
  modal.open();
}

export function privacy(plugin: OpenTubePlugin, onSaved?: () => void) {
  const modal = new Modal(plugin.app);
  modal.titleEl.setText("Privacy and activity");
  const el = modal.contentEl;
  el.addClass("ot-tools");
  const activity = plugin.store.activity;
  const prefs = plugin.store.getSettings();
  el.createEl("p",{text:(prefs.autoRefreshEnabled ? "Scheduled checks on" : "Manual refresh") + " · " +
    (prefs.loadRemoteThumbnails ? "Remote thumbnails on" : "Remote thumbnails off")});
  el.createEl("p",{text:"Counts since OpenTube loaded or you cleared them. Only totals stay in memory. Browser and player traffic after opening isn’t measured."});
  const rows = el.createDiv({attr:{"aria-live":"polite"}});
  const render = () => {
    rows.empty();
    for (const {label,count} of activity.rows()) new Setting(rows).setName(label).controlEl.createEl("strong",{text:String(count)});
  };
  render();
  el.createEl("button",{text:"Update counts"}).onclick = render;
  el.createEl("button",{text:"Clear counts"}).onclick = () => { activity.clear(); render(); };
  el.createEl("p",{text:plugin.drafts?.enabled ? "Draft recovery is on. Unsaved video notes are stored in plain text on this device. Turn recovery off in OpenTube settings to remove these copies." : "Unsaved video notes stay in memory for this session."});
  el.createEl("p",{text:"Local recovery copies contain subscription and viewing data. Vault sync may copy them to other devices. Open Import / Export to review them."});
  el.createEl("button",{text:"Review connection preferences"}).onclick = () => { modal.close(); setup(plugin,onSaved); };
  modal.open();
}

export function shortcuts(plugin: OpenTubePlugin) {
  const modal = new Modal(plugin.app);
  modal.titleEl.setText("Dashboard shortcuts");
  for (const [key,label] of [
    ["J / K or ↓ / ↑","Select next or previous video"],["Enter or O","Open selected video"],
    ["W","Toggle watched"],["P","Toggle watching"],["U","Mark unwatched"],["L","Toggle Watch Later"],
    ["N","Create or open note"],["B","Save to OpenMarks"],["V","Switch layout"],["R","Refresh"],
    [captureLabel(plugin.store.getSettings().captureKey),"Capture time in the player note box"],["Cmd/Ctrl + Enter","Save the player note"],
    ["/","Search"],["Esc","Clear search while typing"],["?","Show shortcuts"]
  ]) new Setting(modal.contentEl).setName(label).controlEl.createEl("kbd",{text:key});
  modal.open();
}

export function reviewCleanup(plugin: OpenTubePlugin) {
  const store = plugin.store;
  const videos = store.cleanupCandidates();
  const days = store.getSettings().retentionDays;
  const modal = new Modal(plugin.app);
  modal.titleEl.setText("Review watched videos");
  const el = modal.contentEl;
  el.addClass("ot-tools");
  el.createEl("p",{text:days ? videos.length + " eligible. Only archived, watched videos inactive for over " + days + " days are included. Watch Later, linked notes and OpenMarks entries are protected. Videos may return on future imports." : "Choose a retention period first."});
  if (videos.length) {
    const list = el.createEl("ul",{cls:"ot-cleanup-list",attr:{tabindex:"0"}});
    for (const v of videos) list.createEl("li",{text:v.channelTitle + " · " + v.title});
    const remove = el.createEl("button",{cls:"mod-warning",text:"Back up and remove " + videos.length});
    remove.onclick = async () => {
      remove.disabled = true;
      try {
        if (store.getSettings().retentionDays !== days) throw Error("Retention changed. Review the list again.");
        const count = await store.cleanup(new Set(videos.map(v => v.id)));
        new Notice(store.hasSaveError ? "Changes are in memory only. Use Retry save." : count + " removed from OpenTube.");
        modal.close();
      } catch (e) { new Notice(String(e)); remove.disabled = false; }
    };
  }
  el.createEl("button",{text:"Close"}).onclick = () => modal.close();
  modal.open();
}
