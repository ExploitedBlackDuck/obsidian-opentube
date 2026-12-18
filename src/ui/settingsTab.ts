import { reviewCleanup, privacy, setup } from "./tools";
import { App, Platform, PluginSettingTab, Setting } from "obsidian";
import type OpenTubePlugin from "../main";
import { OpenMarksMode, SortOrder, ViewMode } from "../types/models";

export class OpenTubeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: OpenTubePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("opentube-settings");

    const settings = this.plugin.store.getSettings();


    new Setting(containerEl).setName("Getting started")
      .addButton(b => b.setButtonText("Guided setup").onClick(() => setup(this.plugin, () => this.display())))
      .addButton(b => b.setButtonText("Privacy and activity").onClick(() => privacy(this.plugin, () => this.display())));
    new Setting(containerEl).setName("Watched video retention")
      .setDesc("Manual cleanup only. Review archived watched videos before removal. OpenTube keeps three recovery copies in the plugin folder before bulk changes. These may sync with your vault.")
      .addDropdown(d => {
        d.addOption("0","Keep all");
        for (const days of [30,90,180,365]) d.addOption(String(days),days+" days");
        d.setValue(String(settings.retentionDays)).onChange(async value => {
          await this.plugin.store.updateSettings({retentionDays:Number(value)});
        });
      }).addButton(b => b.setButtonText("Review cleanup").onClick(() => reviewCleanup(this.plugin)));

    // Privacy & behavior disclosure
    const noticeBox = containerEl.createDiv({ cls: "opentube-privacy-box" });
    new Setting(noticeBox).setName("Privacy and network requests").setHeading();
    const list = noticeBox.createEl("ul");
    list.createEl("li", {
      text: "Refresh uses YouTube Atom feeds and channel lookup uses YouTube pages. Optional history imports use Google’s YouTube Data API and a one-time key. Play in Obsidian loads a YouTube embed. No automatic playback.",
    });
    list.createEl("li", {
      text: "Thumbnails: When enabled below, thumbnails are loaded directly from YouTube's image CDN (i.ytimg.com). Disable thumbnail loading for zero image requests.",
    });
    list.createEl("li", {
      text: "Foreground-only refresh: Automatic checks run only while Obsidian is open. Background notifications while Obsidian is closed are not supported.",
    });
    list.createEl("li", {
      text: "Feed history limit: Public YouTube Atom feeds expose only the ~15 most recent uploads. Uploads published in large bursts between refreshes may be missed, though OpenTube preserves all previously discovered videos locally.",
    });
    list.createEl("li", {
      text: "Local viewing status: New, Unwatched, Watching, Watched, and Watch Later statuses are stored locally in Obsidian and do not reflect or sync with YouTube's actual watch history.",
    });

    new Setting(containerEl).setName("Playback and privacy").setHeading();
    new Setting(containerEl).setName("Default playback")
      .setDesc("Titles, thumbnails and Enter follow this choice. For Premium, use a browser signed in to YouTube. Never enter your Google password in OpenTube.")
      .addDropdown(d => {
        d.addOption("ask","Ask every time").addOption("browser","Default browser").addOption("embedded","In Obsidian");
        if (Platform.isMacOS || settings.playback === "duckduckgo") d.addOption("duckduckgo","DuckDuckGo for Mac");
        d.setValue(settings.playback).onChange(async v => {
          await this.plugin.store.updateSettings({playback:v === "ask" || v === "embedded" || v === "duckduckgo" ? v : "browser"});
        });
      });
    containerEl.createEl("p",{text:"The play button always asks where to play. In Obsidian uses a YouTube embed that contacts Google. Premium may not apply. On Mac, choose DuckDuckGo and enable Duck Player in that browser. OpenTube cannot enforce browser settings or guarantee ad-free playback."});
    new Setting(containerEl).setName("Check both public feeds")
      .setDesc("Check the long-form feed after regular refreshes. Extra videos are saved as Unwatched. Channels set to exclude Shorts use only the long-form feed.")
      .addToggle(t => t.setValue(settings.dualFeed).onChange(async dualFeed => {
        await this.plugin.store.updateSettings({dualFeed});
      }));

    // ---------- Refresh & Rate Limiting ----------
    new Setting(containerEl).setName("Refresh and network limits").setHeading();

    new Setting(containerEl)
      .setName("Automatic refresh while Obsidian is running")
      .setDesc("Turn off to stop scheduled checks. Thumbnails and manual actions can still contact YouTube.")
      .addToggle((toggle) =>
        toggle.setValue(settings.autoRefreshEnabled).onChange(async (val) => {
          await this.plugin.store.updateSettings({ autoRefreshEnabled: val });
          this.plugin.rescheduleAutoRefresh();
        }),
      );

    new Setting(containerEl).setName("Notify me about new uploads")
      .setDesc("Show one Obsidian notice after an automatic check finds new videos.")
      .addToggle(t => t.setValue(settings.notifyNew).onChange(async notifyNew => {
        await this.plugin.store.updateSettings({notifyNew});
      }));

    new Setting(containerEl)
      .setName("Refresh interval (minutes)")
      .setDesc("How often to check public channel Atom feeds while Obsidian is open (5–1440 minutes).")
      .addText((text) =>
        text
          .setValue(String(settings.refreshIntervalMinutes))
          .onChange(async (val) => {
            const parsed = Number.parseInt(val, 10);
            if (Number.isFinite(parsed) && parsed >= 5) {
              await this.plugin.store.updateSettings({ refreshIntervalMinutes: parsed });
              this.plugin.rescheduleAutoRefresh();
            }
          }),
      );

    new Setting(containerEl)
      .setName("Refresh on Obsidian startup")
      .setDesc("Automatically check for new uploads shortly after Obsidian loads.")
      .addToggle((toggle) =>
        toggle.setValue(settings.refreshOnStartup).onChange(async (val) => {
          await this.plugin.store.updateSettings({ refreshOnStartup: val });
        }),
      );

    new Setting(containerEl)
      .setName("Max concurrent feed requests")
      .setDesc("Bounded concurrency cap (1–6) to protect network resources and avoid rate limits.")
      .addSlider((slider) =>
        slider
          .setLimits(1, 6, 1)
          .setValue(settings.maxConcurrentRequests)
          .setDynamicTooltip()
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({ maxConcurrentRequests: val });
            this.plugin.refreshService.syncRateLimiterFromSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Per-host minimum request spacing (ms)")
      .setDesc("Minimum delay between consecutive requests to the same host (100–10,000 ms).")
      .addText((text) =>
        text
          .setValue(String(settings.minHostRequestIntervalMs))
          .onChange(async (val) => {
            const parsed = Number.parseInt(val, 10);
            if (Number.isFinite(parsed) && parsed >= 100) {
              await this.plugin.store.updateSettings({
                minHostRequestIntervalMs: parsed,
              });
              this.plugin.refreshService.syncRateLimiterFromSettings();
            }
          }),
      );

    // ---------- Display & Privacy ----------
    new Setting(containerEl).setName("Display and privacy").setHeading();

    new Setting(containerEl)
      .setName("Load remote thumbnails (i.ytimg.com)")
      .setDesc("Displays video thumbnails from YouTube's image CDN. Disable to render local placeholders only.")
      .addToggle((toggle) =>
        toggle.setValue(settings.loadRemoteThumbnails).onChange(async (val) => {
          await this.plugin.store.updateSettings({ loadRemoteThumbnails: val });
        }),
      );

    new Setting(containerEl)
      .setName("Default layout mode")
      .addDropdown((dd) =>
        dd
          .addOption("grid", "Thumbnail Grid")
          .addOption("list", "Compact List")
          .setValue(settings.defaultViewMode)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              defaultViewMode: val as ViewMode,
            });
          }),
      );

    new Setting(containerEl)
      .setName("Default sort order")
      .addDropdown((dd) =>
        dd
          .addOption("newest", "Newest first")
          .addOption("oldest", "Oldest first")
          .addOption("channel", "Channel name")
          .addOption("title", "Video title")
          .setValue(settings.defaultSortOrder)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              defaultSortOrder: val as SortOrder,
            });
          }),
      );

    new Setting(containerEl)
      .setName("Exclude YouTube Shorts by default")
      .setDesc("Uses UULF long-form playlist feeds for newly added channels.")
      .addToggle((toggle) =>
        toggle.setValue(settings.excludeShortsByDefault).onChange(async (val) => {
          await this.plugin.store.updateSettings({ excludeShortsByDefault: val });
        }),
      );

    // ---------- Obsidian Notes & Bases ----------
    new Setting(containerEl).setName("Notes and Bases").setHeading();

    new Setting(containerEl)
      .setName("Video notes folder")
      .setDesc("Vault folder where OpenTube creates Bases-compatible video notes.")
      .addText((text) =>
        text
          .setPlaceholder("OpenTube/Videos")
          .setValue(settings.notesFolder)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({ notesFolder: val.trim() || "OpenTube/Videos" });
          }),
      );

    new Setting(containerEl)
      .setName("Obsidian Bases file path")
      .setDesc("Path to the generated .base file for querying video notes in Obsidian Bases.")
      .addText((text) =>
        text
          .setPlaceholder("OpenTube/OpenTube Videos.base")
          .setValue(settings.basesFilePath)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              basesFilePath: val.trim() || "OpenTube/OpenTube Videos.base",
            });
          }),
      )
      .addButton((btn) =>
        btn.setButtonText("Generate .base").onClick(async () => {
          await this.plugin.ensureVideoBase();
        }),
      );

    new Setting(containerEl)
      .setName("Include sanitized video description in new notes")
      .addToggle((toggle) =>
        toggle.setValue(settings.includeDescriptionInNote).onChange(async (val) => {
          await this.plugin.store.updateSettings({ includeDescriptionInNote: val });
        }),
      );

    // ---------- OpenMarks Integration ----------
    new Setting(containerEl).setName("OpenMarks integration").setHeading();

    new Setting(containerEl)
      .setName("Enable OpenMarks saving")
      .setDesc("Allow saving video links into OpenMarks with canonical YouTube URL duplicate prevention.")
      .addToggle((toggle) =>
        toggle.setValue(settings.openMarksEnabled).onChange(async (val) => {
          await this.plugin.store.updateSettings({ openMarksEnabled: val });
        }),
      );

    new Setting(containerEl)
      .setName("OpenMarks storage mode")
      .setDesc("Auto uses a compatible OpenMarks plugin when available. Otherwise it creates a standalone Markdown note in the folder below. OpenMarks may fetch favicons according to its own settings.")
      .addDropdown((dd) =>
        dd
          .addOption("auto", "Auto (Plugin API or Folder)")
          .addOption("plugin-api", "OpenMarks plugin only")
          .addOption("markdown-folder", "Markdown Folder")
          .setValue(settings.openMarksMode)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              openMarksMode: val as OpenMarksMode,
            });
          }),
      );

    new Setting(containerEl)
      .setName("OpenMarks folder")
      .setDesc("Vault folder used when saving or checking duplicate bookmark notes.")
      .addText((text) =>
        text
          .setPlaceholder("OpenMarks")
          .setValue(settings.openMarksFolder)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              openMarksFolder: val.trim() || "OpenMarks",
            });
          }),
      );

    new Setting(containerEl)
      .setName("OpenMarks tag")
      .addText((text) =>
        text
          .setPlaceholder("openmarks")
          .setValue(settings.openMarksTag)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              openMarksTag: val.trim() || "openmarks",
            });
          }),
      );
  }
}
