import { Modal } from "obsidian";
import type OpenTubePlugin from "../main";
import type { Course } from "../services/courses";
import { runCourseCaptions } from "../services/courseCaptions";
import { actionMessage } from "./i18n";

export class CourseCaptionModal extends Modal {
  private readonly controller = new AbortController();

  constructor(private readonly plugin: OpenTubePlugin, private readonly course: Course) {
    super(plugin.app);
  }

  onClose() {
    this.controller.abort();
    if (this.plugin.captionDialog === this) this.plugin.captionDialog = undefined;
    this.contentEl.empty();
  }

  onOpen() {
    const { contentEl: root, plugin, course } = this;
    this.setTitle("Download course transcripts");
    root.createEl("h3", { text: course.title });
    if (!plugin.canDownloadCaptions()) {
      root.createEl("p", { text: "In Settings → OpenTube → Advanced settings, find or enter your local yt-dlp path and allow caption downloads. Then reopen this course." });
      root.createEl("button", {text:"Close"}).onclick = () => this.close();
      return;
    }
    const language = plugin.captionPrefs.get().language;
    root.createEl("p", {text: course.entries.length + " lessons · " + (language === "de" ? "German" : "English") +
      ". OpenTube will request missing captions from YouTube one video at a time. Only download captions you have permission to save."});
    root.createEl("p", {text: "Existing notes stay untouched. Closing this window stops the queue. Run it again to pick up where you left off."});
    const summary = root.createEl("p", {attr: {role:"status"}});
    const detail = root.createEl("p");
    const start = root.createEl("button", {text:"Download missing transcripts",cls:"mod-cta"});
    const stop = root.createEl("button", {text:"Cancel"});
    stop.onclick = () => this.close();
    start.onclick = async () => {
      if (start.disabled) return;
      start.disabled = true;
      const signal = this.controller.signal;
      stop.onclick = () => { stop.disabled = true; this.controller.abort(); };
      summary.setText("Checking saved transcripts…");
      try {
        const result = await runCourseCaptions(course.entries, async (id, title, signal) => {
          detail.setText(title);
          return plugin.captionDownloader.download(id,title,{language,signal,background:true,course:true});
        }, signal, p => {
          const done = p.downloaded+p.existing+p.skipped+p.unavailable+p.failed;
          summary.setText(done+" of "+p.total+" checked · "+p.downloaded+" saved · "+p.existing+
            " already saved · "+p.skipped+" skipped · "+p.unavailable+" unavailable · "+p.failed+" failed");
        });
        detail.setText(result.reason ? actionMessage(result.reason) : result.cancelled ? "Stopped. Saved transcripts are still available." :
          "Finished. Run Search transcripts to review saved captions.");
      } catch (err) {
        detail.setText(actionMessage(err));
      } finally {
        stop.disabled = false;
        stop.setText("Close");
        stop.onclick = () => this.close();
        start.remove();
      }
    };
  }
}
