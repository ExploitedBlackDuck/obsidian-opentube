import { t } from "./i18n";
import { captureLabel } from "./captureShortcut";
import { reviewCleanup, privacy, setup } from "./tools";
import { findYtDlp } from "../services/findYtDlp";
import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type OpenTubePlugin from "../main";
import { CaptionPrefsStore } from "../storage/captionPrefs";
import { isDesktopCaptionSupported } from "../services/ytDlpCaptions";
import { OpenMarksMode, SortOrder, ViewMode } from "../types/models";

// Plain data and existing Setting methods also work in the pre-1.13 renderer.
interface AdvancedPage {
  type: "page";
  name: string;
  desc: string;
  items: Row[];
}

interface Row {
  name: string;
  desc?: string;
  render: (setting: Setting) => void;
}

export class OpenTubeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: OpenTubePlugin,
  ) {
    super(app, plugin);
  }


  // Older hosts call display(). Newer hosts render and index the same rows.
  display(): void { this.renderLegacy(); }

  private renderLegacy(): void {
    this.containerEl.empty();
    const render = (parent: HTMLElement, row: Row) => {
      const setting = new Setting(parent).setName(row.name);
      if (row.desc) setting.setDesc(row.desc);
      row.render(setting);
    };
    for (const row of this.getSettingDefinitions()) {
      if ("items" in row) {
        const details = this.containerEl.createEl("details", {cls:"ot-advanced"});
        details.createEl("summary", {text:row.name});
        details.createEl("p", {text:row.desc});
        for (const item of row.items) render(details, item);
      } else render(this.containerEl, row);
    }
  }

  private redraw(tab: Omit<PluginSettingTab, "update"> & {update?: () => void} = this): void {
    if (typeof tab.update === "function") tab.update();
    else this.renderLegacy();
  }

  getSettingDefinitions(): (Row | AdvancedPage)[] {
    const basic: Row[] = [];
    const advanced: Row[] = [];
    let rows = basic;
    const row = (name: string, configure: (setting: Setting) => void, desc?: string) => {
      rows.push({name, desc, render: setting => {
        this.containerEl.addClass("opentube-settings");
        configure(setting);
      }});
    };
    // Obsidian can reuse these definitions after the store replaces its settings.
    const settings = () => this.plugin.store.getSettings();

    row(t("gettingStarted"), setting => void setting
      .addButton(b => b.setButtonText(t("guided")).onClick(() => setup(this.plugin, () => this.redraw())))
      .addButton(b => b.setButtonText(t("privacy")).onClick(() => privacy(this.plugin, () => this.redraw()))));

    row(t("thumbnails"), setting => void setting
      .addToggle((toggle) =>
        toggle.setValue(settings().loadRemoteThumbnails).onChange(async (val) => {
          await this.plugin.store.updateSettings({ loadRemoteThumbnails: val });
        }),
      ),
      t("thumbnailHelp"));

    row(t("defaultPlayback"), setting => void setting
      .addDropdown(d => {
        d.addOption("ask",t("ask")).addOption("browser",t("defaultBrowser")).addOption("embedded",t("inApp"));
        d.setValue(settings().playback).onChange(async v => {
          await this.plugin.store.updateSettings({playback:v === "ask" || v === "embedded" ? v : "browser"});
        });
      }),
      t("playHelp"));

    row(t("autoRefresh"), setting => void setting
      .addToggle((toggle) =>
        toggle.setValue(settings().autoRefreshEnabled).onChange(async (val) => {
          await this.plugin.store.updateSettings({ autoRefreshEnabled: val });
          this.plugin.rescheduleAutoRefresh();
        }),
      ),
      t("autoHelp"));

    row(t("titleOnly"), setting => void setting.addToggle(toggle =>
      toggle.setValue(!!settings().titleOnly).onChange(async titleOnly => {
        await this.plugin.store.updateSettings({titleOnly});
      })),t("titleOnlyHelp"));

    row(t("notesFolder"), setting => void setting
      .addText((text) =>
        text
          .setPlaceholder("OpenTube/Videos")
          .setValue(settings().notesFolder)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({ notesFolder: val.trim() || "OpenTube/Videos" });
          }),
      ),
      t("notesHelp"));

    row(t("shortcut"), setting => void setting.addDropdown(dropdown=>{
      for (const key of ["Enter","Y","off"] as const) dropdown.addOption(key,captureLabel(key));
      dropdown.setValue(settings().captureKey).onChange(async key=>{
        if (key==="Enter" || key==="Y" || key==="off") await this.plugin.store.updateSettings({captureKey:key});
      });
    }), t("shortcutHelp"));

    row(t("layout"), setting => void setting
      .addDropdown((dd) =>
        dd
          .addOption("grid", t("grid"))
          .addOption("list", t("list"))
          .setValue(settings().defaultViewMode)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              defaultViewMode: val as ViewMode,
            });
          }),
      ));

    rows = advanced;

    row(t("playPrivacy"), setting => void setting.setHeading());

    row(t("networkPrivacy"), setting => void setting
      .setClass("opentube-privacy-box"),
      t("networkHelp"));

    row(t("playOptions"), setting => void setting.setClass("ot-playback-info"),
      t("optionsHelp"));

    row(t("ipadBetaHeading"), setting => void setting.setClass("ot-playback-info"),
      t("ipadBetaInfo"));

    row(t("networkLimits"), setting => void setting.setHeading());

    row(t("bothFeeds"), setting => void setting
      .addToggle(t => t.setValue(settings().dualFeed).onChange(async dualFeed => {
        await this.plugin.store.updateSettings({dualFeed});
      })),
      t("bothHelp"));

    row(t("notify"), setting => void setting
      .addToggle(t => t.setValue(settings().notifyNew).onChange(async notifyNew => {
        await this.plugin.store.updateSettings({notifyNew});
      })),
      t("notifyHelp"));

    row(t("interval"), setting => void setting
      .addText((text) =>
        text
          .setValue(String(settings().refreshIntervalMinutes))
          .onChange(async (val) => {
            const parsed = Number.parseInt(val, 10);
            if (Number.isFinite(parsed) && parsed >= 5) {
              await this.plugin.store.updateSettings({ refreshIntervalMinutes: parsed });
              this.plugin.rescheduleAutoRefresh();
            }
          }),
      ),
      t("intervalHelp"));

    row(t("startup"), setting => void setting
      .addToggle((toggle) =>
        toggle.setValue(settings().refreshOnStartup).onChange(async (val) => {
          await this.plugin.store.updateSettings({ refreshOnStartup: val });
        }),
      ),
      t("startupHelp"));

    row(t("requestCap"), setting => void setting
      .addDropdown(d => {
        for (let n = 1; n <= 6; n++) d.addOption(String(n), String(n));
        d.setValue(String(settings().maxConcurrentRequests)).onChange(async value => {
          await this.plugin.store.updateSettings({maxConcurrentRequests: Number(value)});
          this.plugin.refreshService.syncRateLimiterFromSettings();
        });
      }),
      t("capHelp"));

    row(t("spacing"), setting => void setting
      .addText((text) =>
        text
          .setValue(String(settings().minHostRequestIntervalMs))
          .onChange(async (val) => {
            const parsed = Number.parseInt(val, 10);
            if (Number.isFinite(parsed) && parsed >= 100) {
              await this.plugin.store.updateSettings({
                minHostRequestIntervalMs: parsed,
              });
              this.plugin.refreshService.syncRateLimiterFromSettings();
            }
          }),
      ),
      t("spacingHelp"));

    row(t("displayPrivacy"), setting => void setting.setHeading());

    row(t("sortOrder"), setting => void setting
      .addDropdown((dd) =>
        dd
          .addOption("newest", t("newFirst"))
          .addOption("oldest", t("oldFirst"))
          .addOption("channel", t("channelName"))
          .addOption("title", t("videoTitle"))
          .setValue(settings().defaultSortOrder)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              defaultSortOrder: val as SortOrder,
            });
          }),
      ));

    row(t("excludeShorts"), setting => void setting
      .addToggle((toggle) =>
        toggle.setValue(settings().excludeShortsByDefault).onChange(async (val) => {
          await this.plugin.store.updateSettings({ excludeShortsByDefault: val });
        }),
      ),
      t("excludeHelp"));

    row(t("notesBases"), setting => void setting.setHeading());

    const drafts=this.plugin.drafts;
    if (drafts?.available) row(t("recovery"), setting => void setting
      .addButton(button=>{
        const render=()=>button.setButtonText(drafts.enabled ? t("recoveryOff") : t("recoveryOn"));
        render();
        button.onClick(()=>{
          drafts.setRecovery(!drafts.enabled);
          render();
        });
      }), t("recoveryInfo"));

    row(t("retention"), setting => void setting
      .addDropdown(d => {
        d.addOption("0",t("keepAll"));
        for (const days of [30,90,180,365]) d.addOption(String(days),days+t("days"));
        d.setValue(String(settings().retentionDays)).onChange(async value => {
          await this.plugin.store.updateSettings({retentionDays:Number(value)});
        });
      }).addButton(b => b.setButtonText(t("cleanup")).onClick(() => reviewCleanup(this.plugin))),
      t("retentionHelp"));

    row(t("basePath"), setting => void setting
      .addText((text) =>
        text
          .setPlaceholder("OpenTube/OpenTube Videos.base")
          .setValue(settings().basesFilePath)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              basesFilePath: val.trim() || "OpenTube/OpenTube Videos.base",
            });
          }),
      )
      .addButton((btn) =>
        btn.setButtonText(t("generateBase")).onClick(async () => {
          await this.plugin.ensureVideoBase();
        }),
      ),
      t("baseHelp"));

    row(t("includeDescription"), setting => void setting
      .addToggle((toggle) =>
        toggle.setValue(settings().includeDescriptionInNote).onChange(async (val) => {
          await this.plugin.store.updateSettings({ includeDescriptionInNote: val });
        }),
      ));

    if (isDesktopCaptionSupported()) {
      const getCaptionStore = () =>
        this.plugin.captionPrefs ??
        new CaptionPrefsStore(
          this.app,
        );

      row(t("ytdlpHeading"), setting => void setting.setHeading());

      row(t("ytdlpPrivacy"), setting => void setting.setClass("opentube-privacy-box"));

      row(t("ytdlpPermit"), setting => void setting
        .addToggle((toggle) =>
          toggle.setValue(getCaptionStore().get().permitted).onChange((val) => {
            getCaptionStore().update({ permitted: val });
            this.redraw();
          }),
        ),
        t("ytdlpPermitHelp"));

      row("Find yt-dlp", setting => void setting.addButton(button => {
        button.setButtonText("Find installation").onClick(async () => {
          button.setDisabled(true);
          try {
            const file = await findYtDlp();
            if (!button.buttonEl.isConnected) return;
            if (!file) {
              new Notice("No installation found. Install yt-dlp or enter its full path below.");
              return;
            }
            setting.setDesc(file);
            setting.addButton(use => use.setButtonText("Use this path").onClick(() => {
              getCaptionStore().update({ executablePath: file });
              this.redraw();
            }));
          } catch { new Notice("Enter the full path to yt-dlp below."); }
        });
      }), "Check common installation folders on this device. Review the path before using it.");

      row(t("ytdlpPath"), setting => void setting
        .addText((text) =>
          text
            .setPlaceholder("/opt/homebrew/bin/yt-dlp")
            .setValue(getCaptionStore().get().executablePath)
            .onChange((val) => {
              getCaptionStore().update({ executablePath: val });
            }),
        ),
        t("ytdlpPathHelp"));

      row(t("ytdlpLang"), setting => void setting
        .addDropdown((dd) =>
          dd
            .addOption("en", t("ytdlpLangEn"))
            .addOption("de", t("ytdlpLangDe"))
            .setValue(getCaptionStore().get().language)
            .onChange((val) => {
              getCaptionStore().update({ language: val === "de" ? "de" : "en" });
            }),
        ));

      row(t("ytdlpAutoOpen"), setting => void setting
        .addToggle((toggle) =>
          toggle
            .setDisabled(!getCaptionStore().get().permitted)
            .setValue(getCaptionStore().get().autoDownloadOnOpen)
            .onChange((val) => {
              getCaptionStore().update({ autoDownloadOnOpen: val });
            }),
        ),
        t("ytdlpAutoOpenHelp"));
    }

    row(t("openMarks"), setting => void setting.setHeading());

    row(t("enableMarks"), setting => void setting
      .addToggle((toggle) =>
        toggle.setValue(settings().openMarksEnabled).onChange(async (val) => {
          await this.plugin.store.updateSettings({ openMarksEnabled: val });
        }),
      ),
      t("marksHelp"));

    row(t("marksMode"), setting => void setting
      .addDropdown((dd) =>
        dd
          .addOption("auto", t("marksAuto"))
          .addOption("plugin-api", t("marksPlugin"))
          .addOption("markdown-folder", t("marksFolderMode"))
          .setValue(settings().openMarksMode)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              openMarksMode: val as OpenMarksMode,
            });
          }),
      ),
      t("marksModeHelp"));

    row(t("marksFolder"), setting => void setting
      .addText((text) =>
        text
          .setPlaceholder("OpenMarks")
          .setValue(settings().openMarksFolder)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              openMarksFolder: val.trim() || "OpenMarks",
            });
          }),
      ),
      t("marksFolderHelp"));

    row(t("marksTag"), setting => void setting
      .addText((text) =>
        text
          .setPlaceholder("openmarks")
          .setValue(settings().openMarksTag)
          .onChange(async (val) => {
            await this.plugin.store.updateSettings({
              openMarksTag: val.trim() || "openmarks",
            });
          }),
      ));

    return [...basic, {type:"page", name:t("advancedSettings"), desc:t("advancedHelp"), items:advanced}];
  }
}
