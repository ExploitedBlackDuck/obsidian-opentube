import { App, Modal, Notice, Setting } from "obsidian";
import { historyRows } from "../storage/historyCsv";
import { RefreshService } from "../services/refreshService";
import { loadUploads } from "../network/uploadHistory";
import { Channel } from "../types/models";
import { OpenTubeStore } from "../storage/store";

export class HistoryModal extends Modal {
  private cancel = new AbortController();
  constructor(app: App, private store: OpenTubeStore, private channel: Channel, private refresh: RefreshService) { super(app); }
  onOpen() {
    const root = this.contentEl;
    root.createEl("h2", {text:this.channel.title});
    root.createEl("p",{text:"Add older videos without a Google key. Existing viewing status and your normal refresh source stay unchanged."});
    new Setting(root).setName(this.channel.excludeShorts ? "Check all uploads" : "Check long-form uploads")
      .setDesc("Check the alternate YouTube feed once. Its recent uploads may overlap or be unavailable.")
      .addButton(b => b.setButtonText("Check feed").onClick(async () => {
        b.setDisabled(true);
        try {
          const res = await this.refresh.checkOtherFeed(this.channel.id);
          new Notice(res.added + " added from " + res.found + " uploads.");
        } catch (e) { new Notice(e instanceof Error ? e.message : "Feed unavailable"); }
        finally { b.setDisabled(false); }
      }));
    const local = root.createEl("details");
    local.createEl("summary",{text:"Import video history from CSV"});
    local.createEl("p",{text:"Paste up to 5,000 rows for this channel. Use a date like 2026-12-17. Format (video, short, live) and duration (m:ss or h:mm:ss) are optional."});
    const input = local.createEl("textarea",{cls:"opentube-import-textarea",attr:{"aria-label":"Video history CSV",rows:"5"}});
    input.value = "video_id,title,published,format,duration\n";
    const result = local.createEl("p");
    new Setting(local).addButton(b => b.setButtonText("Import CSV").onClick(async () => {
      b.setDisabled(true);
      try {
        const rows = historyRows(input.value, this.channel);
        await this.store.checkpoint();
        const added = await this.store.addHistory(this.channel.id, rows);
        result.setText(added + " added. Existing entries keep their status and any saved details.");
      } catch (e) {result.setText(e instanceof Error ? e.message : "Import failed");}
      finally { b.setDisabled(false); }
    }));
    const el = root.createEl("details");
    el.createEl("summary",{text:"Optional Google API import · 30 or 50 uploads"});
    el.createEl("h2", {text: "Load recent uploads"});
    el.createEl("p", {text: this.channel.title + " · Includes Shorts. Existing videos and viewing history stay unchanged. Regular feed refreshes still work without a key."});
    let count: 30 | 50 = 30;
    new Setting(el).setName("Latest uploads").addDropdown(d => d.addOption("30","30").addOption("50","50")
      .setValue("30").onChange(value => { count = value === "50" ? 50 : 30; }));
    const key = el.createEl("input", {type:"password", attr:{"aria-label":"YouTube Data API key", placeholder:"YouTube Data API key", autocomplete:"off"}});
    el.createEl("p", {text:"Use a key restricted to YouTube Data API v3. This sends the key and channel lookup to Google for this import only. OpenTube doesn't save the key."});
    new Setting(el).addButton(b => b.setButtonText("Load uploads").setCta().onClick(async () => {
      if (!key.value.trim()) { key.focus(); return; }
      b.setDisabled(true);
      const timer = window.setTimeout(() => this.cancel.abort(), 30000);
      try {
        const pending = loadUploads(this.channel, count, key.value, this.cancel.signal, fetch, this.store.activity);
        key.value = "";
        const entries = await pending;
        if (this.cancel.signal.aborted) throw Error();
        try { await this.store.checkpoint(); } catch (error) { new Notice(String(error)); return; }
        if (this.cancel.signal.aborted) return;
        const added = await this.store.addHistory(this.channel.id, entries);
        new Notice(added + " added from " + entries.length + " available uploads.");
        this.close();
      } catch {
        if (el.isConnected) new Notice("Couldn’t load uploads. Check your connection, key and YouTube Data API quota.");
        this.cancel = new AbortController();
      } finally { window.clearTimeout(timer); b.setDisabled(false); }
    }));
  }
  onClose() { this.cancel.abort(); this.contentEl.empty(); }
}
