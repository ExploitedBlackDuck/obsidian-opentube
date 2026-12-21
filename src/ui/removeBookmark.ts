import { getFrontMatterInfo, Modal, Notice, parseYaml, TFile } from "obsidian";
import type OpenTubePlugin from "../main";
import type { VideoItem } from "../types/models";
import { bookmarkPath, matchesBookmark } from "../services/bookmarkFiles";
import { t } from "./i18n";

export class RemoveBookmarkModal extends Modal {
  private readonly ref?: string;
  private busy = false;

  constructor(private readonly plugin: OpenTubePlugin, private readonly video: VideoItem) {
    super(plugin.app);
    this.ref = video.openMarksRef;
  }

  private current() {
    const saved = this.plugin.store.getVideo(this.video.id);
    return saved?.savedToOpenMarks && saved.openMarksRef === this.ref;
  }

  private async verifiedFile() {
    const path = this.ref;
    if (!bookmarkPath(path)) return;
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.stat.size > 1024 * 1024) return;
    const content = await this.app.vault.read(file);
    const info = getFrontMatterInfo(content);
    if (!info.exists || !this.current() || file.path !== path ||
        this.plugin.store.listVideos().some(v => v.notePath === path)) return;
    if (matchesBookmark(path, this.plugin.store.getSettings().openMarksFolder,
        this.video.id, parseYaml(info.frontmatter))) return file;
  }

  async onOpen() {
    const el = this.contentEl;
    this.titleEl.setText(t("removeBookmark"));
    el.createEl("strong", {text:this.video.title});
    if (bookmarkPath(this.ref)) el.createEl("p",{text:this.ref});
    el.createEl("p",{text:t("unlinkHint")});
    const row = el.createDiv({cls:"modal-button-container"});
    row.createEl("button",{text:t("cancelAction")}).onclick = () => this.close();
    row.createEl("button",{text:t("unlinkBookmark")}).onclick = () => void this.remove();
    const file = await this.verifiedFile().catch(() => undefined);
    if (!file || !row.isConnected) return;
    el.insertBefore(el.createEl("p",{text:t("trashHint")}),row);
    row.createEl("button",{text:t("trashBookmark"),cls:"mod-warning"}).onclick = () => void this.remove(file);
  }

  private async remove(file?: TFile) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!this.current()) throw Error();
      if (file) {
        if (await this.verifiedFile() !== file || !this.contentEl.isConnected ||
            this.app.vault.getAbstractFileByPath(file.path) !== file) throw Error();
        await this.app.fileManager.trashFile(file);
      }
      await this.plugin.store.reconcileBookmarks((ref,id) =>
        id === this.video.id && ref === this.ref ? null : ref);
      new Notice(t(file ? "bookmarkTrashed" : "bookmarkCleared"));
    } catch { new Notice(t("bookmarkChanged")); }
    finally { this.close(); }
  }
}
