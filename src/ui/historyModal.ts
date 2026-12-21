import { formatMessage, t } from "./i18n";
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
    root.createEl("p",{text:t("historyIntro")});
    new Setting(root).setName(this.channel.excludeShorts ? t("historyAll") : t("historyLong"))
      .setDesc(t("historyHelp"))
      .addButton(b => b.setButtonText(t("historyCheck")).onClick(async () => {
        b.setDisabled(true);
        try {
          const res = await this.refresh.checkOtherFeed(this.channel.id);
          new Notice(formatMessage("historyFound",{added:res.added,found:res.found}));
        } catch (e) { new Notice(e instanceof Error ? e.message : t("historyUnavailable")); }
        finally { b.setDisabled(false); }
      }));
    const local = root.createEl("details");
    local.createEl("summary",{text:t("historyCsv")});
    local.createEl("p",{text:t("historyPaste")});
    const input = local.createEl("textarea",{cls:"opentube-import-textarea",attr:{"aria-label":t("historyCsvLabel"),rows:"5"}});
    input.value = "video_id,title,published,format,duration\n";
    const result = local.createEl("p");
    new Setting(local).addButton(b => b.setButtonText(t("historyImport")).onClick(async () => {
      b.setDisabled(true);
      try {
        const rows = historyRows(input.value, this.channel);
        await this.store.checkpoint();
        const added = await this.store.addHistory(this.channel.id, rows);
        result.setText(formatMessage("historyImported",{added}));
      } catch (e) {result.setText(e instanceof Error ? e.message : t("historyFailed"));}
      finally { b.setDisabled(false); }
    }));
    const el = root.createEl("details");
    el.createEl("summary",{text:t("historyApi")});
    el.createEl("h2", {text: t("historyLoad")});
    el.createEl("p", {text: formatMessage("historyApiHelp",{channel:this.channel.title})});
    let count: 30 | 50 = 30;
    new Setting(el).setName(t("historyLatest")).addDropdown(d => d.addOption("30","30").addOption("50","50")
      .setValue("30").onChange(value => { count = value === "50" ? 50 : 30; }));
    const key = el.createEl("input", {type:"password", attr:{"aria-label":t("historyKey"), placeholder:t("historyKey"), autocomplete:"off"}});
    el.createEl("p", {text:t("historyPrivacy")});
    new Setting(el).addButton(b => b.setButtonText(t("historySubmit")).setCta().onClick(async () => {
      if (!key.value.trim()) { key.focus(); return; }
      b.setDisabled(true);
      const timer = window.setTimeout(() => this.cancel.abort(), 30000);
      try {
        // Bind to the owning window, including popouts. requestUrl lacks abort and redirect policy.
        const owner = key.ownerDocument.defaultView;
        if (!owner) throw Error(t("historyClosed"));
        const pending = loadUploads(this.channel, count, key.value, this.cancel.signal,
          owner.fetch.bind(owner), this.store.activity);
        key.value = "";
        const entries = await pending;
        if (this.cancel.signal.aborted) throw Error();
        try { await this.store.checkpoint(); } catch (error) { new Notice(String(error)); return; }
        if (this.cancel.signal.aborted) return;
        const added = await this.store.addHistory(this.channel.id, entries);
        new Notice(formatMessage("historyAvailable",{added,found:entries.length}));
        this.close();
      } catch {
        if (el.isConnected) new Notice(t("historyError"));
        this.cancel = new AbortController();
      } finally { window.clearTimeout(timer); b.setDisabled(false); }
    }));
  }
  onClose() { this.cancel.abort(); this.contentEl.empty(); }
}
