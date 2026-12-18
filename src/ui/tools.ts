import { Modal, Notice, Setting } from "obsidian";
import type OpenTubePlugin from "../main";
import { AddChannelModal, ImportExportModal } from "./modals";

export function setup(plugin: OpenTubePlugin, onSaved?: () => void) {
  const modal = new Modal(plugin.app);
  const el = modal.contentEl;
  el.addClass("ot-tools");
  const prefs = plugin.store.getSettings();
  let auto = prefs.autoRefreshEnabled, images = prefs.loadRemoteThumbnails;
  const first = () => {
    el.empty();
    modal.titleEl.setText("1 of 2 · Choose how to connect");
    el.createEl("p",{text:"Your library lives in this vault. No Google account or API key is required. Adding or refreshing a channel contacts YouTube."});
    new Setting(el).setName("Check for uploads automatically")
      .setDesc("While Obsidian is open, check channels on their schedules. The default interval is " + prefs.refreshIntervalMinutes + " minutes.")
      .addToggle(t => t.setValue(auto).onChange(v => { auto = v; }));
    new Setting(el).setName("Show remote thumbnails")
      .setDesc("Viewing the dashboard can load images from i.ytimg.com.")
      .addToggle(t => t.setValue(images).onChange(v => { images = v; }));
    el.createEl("button",{text:"Next",cls:"mod-cta"}).onclick = () => { second(); el.querySelector("button")?.focus(); };
  };
  const second = () => {
    el.empty();
    modal.titleEl.setText("2 of 2 · Start your library");
    el.createEl("p",{text:(auto ? "Scheduled checks" : "Manual checks") + " · " + (images ? "YouTube thumbnails" : "Local placeholders")});
    el.createEl("p",{text:"Choose an action to save these preferences. You can change them later in OpenTube. Close without choosing to cancel."});
    el.createEl("button",{text:"Back"}).onclick = () => { first(); el.querySelector("button")?.focus(); };
    const finish = (label:string, next:()=>void) => {
      el.createEl("button",{text:label}).onclick = async () => {
        await plugin.store.updateSettings({autoRefreshEnabled:auto, loadRemoteThumbnails:images});
        plugin.rescheduleAutoRefresh();
        onSaved?.();
        modal.close();
        next();
      };
    };
    finish("Add channel", () => new AddChannelModal(plugin.app,plugin.store,plugin.channelResolver,plugin.refreshService).open());
    finish("Import library", () => new ImportExportModal(plugin.app,plugin.store).open());
    finish("Save preferences", () => new Notice(plugin.store.hasSaveError ? "Use Retry save on the dashboard." : "Preferences saved."));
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
