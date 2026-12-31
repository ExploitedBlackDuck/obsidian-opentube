import { pocketTubePanel } from "./pocketTube";
import { formatMessage, statusLabel, t, uiLocale } from "./i18n";
import { dismissTouchKeyboard, ipadEditor } from "./ipadEditor";
import { showDraftReview } from "./draftReview";
import { clock, parseDuration, validFormat, Format } from "../services/videoFormat";
import {
  formatFilterTerms,
  parseFilterTerms,
  previewChannelFilter,
} from "../services/videoFilter";
import { isPlaylist } from "../security/urlValidator";
import { researchTools } from "./research";
import { HistoryModal } from "./historyModal";
import { VideoDrafts } from "../services/drafts";
import { importSubscriptionsCsv, previewSubscriptionsCsv } from "../storage/subscriptionsCsv";
import { App, Modal, Notice, Setting } from "obsidian";
import {
  Channel,
  Collection,
  getChannelCollectionIds,
  VideoFilterOverride,
  VideoItem,
  WatchStatus,
} from "../types/models";
import { OpenTubeStore } from "../storage/store";
import { ChannelResolver } from "../network/channelResolver";
import { RefreshService } from "../services/refreshService";
import {
  exportLibraryJson,
  exportSubscriptionsOpml,
  importLibraryJson,
  type JsonImportResult,
  reviewBackup, StaleBackupPreview,
  importSubscriptionsOpml,
  previewSubscriptionsOpml,
} from "../storage/importExport";

function renderCollectionMembershipPicker(
  parentEl: HTMLElement,
  store: OpenTubeStore,
  initialIds: readonly string[],
  onChange: (ids: string[]) => void,
): void {
  const collections = typeof store.listCollections === "function" ? store.listCollections() : [];
  let selectedIds = [...new Set(initialIds.filter((id) => collections.some((c) => c.id === id)))];

  let dropdownRef: { setValue(v: string): unknown } | undefined;
  new Setting(parentEl)
    .setName(t("subCollections"))
    .setDesc(t("subCollectionsHelp"))
    .addDropdown((dropdown) => {
      dropdownRef = dropdown;
      dropdown.addOption("", t("addMembership"));
      for (const col of collections) {
        dropdown.addOption(col.id, store.getCollectionPath(col.id));
      }
      dropdown.setValue("");
      dropdown.onChange((val) => {
        if (!val) return;
        if (!selectedIds.includes(val)) {
          selectedIds = [...selectedIds, val];
          onChange([...selectedIds]);
          renderChips();
        }
        dropdownRef?.setValue("");
      });
    });

  const chipsWrap = parentEl.createDiv({ cls: "ot-collection-chips" });
  const renderChips = () => {
    chipsWrap.empty();
    if (selectedIds.length === 0) {
      chipsWrap.createSpan({ cls: "ot-collection-empty", text: t("subNone") });
      return;
    }
    for (const cid of selectedIds) {
      const pathLabel = store.getCollectionPath(cid) || cid;
      const chip = chipsWrap.createSpan({
        cls: "ot-collection-chip",
        attr: { "data-collection-id": cid },
      });
      chip.createSpan({ text: pathLabel });
      const removeBtn = chip.createEl("button", {
        cls: "ot-chip-remove",
        text: "×",
        attr: {
          type: "button",
          "aria-label": formatMessage("removeFromCollection", { collection: pathLabel }),
          title: formatMessage("removeFromCollection", { collection: pathLabel }),
        },
      });
      removeBtn.addEventListener("click", () => {
        selectedIds = selectedIds.filter((id) => id !== cid);
        onChange([...selectedIds]);
        renderChips();
      });
    }
  };
  renderChips();
}

export class AddChannelModal extends Modal {
  private input = "";
  private collectionIds: string[] = [];
  private excludeShorts: boolean;
  private busy = false;

  constructor(
    app: App,
    private readonly store: OpenTubeStore,
    private readonly resolver: ChannelResolver,
    private readonly refreshService: RefreshService,
    private readonly onAdded?: (channel: Channel) => void,
  ) {
    super(app);
    this.excludeShorts = this.store.getSettings().excludeShortsByDefault;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    contentEl.createEl("h2", { text: t("followSource") });
    contentEl.createEl("p", {
      cls: "opentube-modal-desc",
      text: t("followHint"),
    });

    const statusEl = contentEl.createDiv({ cls: "opentube-modal-status", attr: {role:"status"} });

    new Setting(contentEl)
      .setName(t("followUrl"))
      .setDesc(t("followExamples"))
      .addText((text) => {
        text
          .setPlaceholder(t("followPlaceholder"))
          .onChange((value) => {
            this.input = value;
          });
        text.inputEl.addEventListener("keydown", (evt) => {
          if (evt.key === "Enter") {
            evt.preventDefault();
            void this.submit(statusEl);
          }
        });
        window.setTimeout(() => text.inputEl.focus(), 20);
      });

    renderCollectionMembershipPicker(contentEl, this.store, this.collectionIds, (ids) => {
      this.collectionIds = ids;
    });

    new Setting(contentEl)
      .setName(t("subExclude"))
      .setDesc(t("subExcludeHint"))
      .addToggle((toggle) => {
        toggle.setValue(this.excludeShorts).onChange((val) => {
          this.excludeShorts = val;
        });
      });

    new Setting(contentEl)
      .addButton((btn) =>
        btn.setButtonText(t("cancelAction")).onClick(() => this.close()),
      )
      .addButton((btn) =>
        btn
          .setButtonText(t("subAdd"))
          .setCta()
          .onClick(() => void this.submit(statusEl)),
      );
  }

  private async submit(statusEl: HTMLElement): Promise<void> {
    if (this.busy) return;
    if (!this.input.trim()) {
      statusEl.setText(t("subEmpty"));
      statusEl.addClass("is-error");
      return;
    }

    this.busy = true;
    statusEl.removeClass("is-error");
    statusEl.setText(t("subBusy"));

    try {
      const resolved = await this.resolver.resolve(this.input, {
        excludeShorts: this.excludeShorts,
        verifyFeed: false,
        timeoutMs: this.store.getSettings().requestTimeoutMs,
      });

      const { channel, created } = await this.store.addChannel({
        id: resolved.channelId,
        title: resolved.title,
        handle: resolved.handle,
        excludeShorts: resolved.excludeShorts,
        ...(this.collectionIds.length > 0
          ? { collectionIds: this.collectionIds, collectionId: this.collectionIds[0] }
          : {}),
      });

      let refreshResult;
      try {
        refreshResult = await this.refreshService.refreshChannel(channel.id);
      } catch (error) {
        if (created) await this.store.removeChannel(channel.id, false);
        throw error;
      }

      if (created && !refreshResult.ok) {
        await this.store.removeChannel(channel.id, false);
        statusEl.setText(
          formatMessage("subLoad",{error:refreshResult.error ?? t("subUnknown")}),
        );
        statusEl.addClass("is-error");
        return;
      }

      const finalTitle = this.store.getChannel(channel.id)?.title ?? channel.title;
      if (this.store.hasSaveError) {
        new Notice(t("subMemory"));
      } else if (!refreshResult.ok) {
        new Notice(t("subExistingError"));
      } else if (created) {
        new Notice(
          formatMessage("subAdded",{name:finalTitle,count:refreshResult.newVideosCount}),
        );
      } else {
        new Notice(formatMessage("subAlready",{name:finalTitle}));
      }

      this.onAdded?.(this.store.getChannel(channel.id) ?? channel);
      this.close();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      statusEl.setText(msg);
      statusEl.addClass("is-error");
    } finally {
      this.busy = false;
    }
  }
}

export class CollectionModal extends Modal {
  private name: string;
  private parentId: string | null;

  constructor(
    app: App,
    private readonly store: OpenTubeStore,
    private readonly editing?: Collection,
  ) {
    super(app);
    this.name = editing?.name ?? "";
    this.parentId = editing?.parentId ?? null;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    contentEl.createEl("h2", {
      text: this.editing ? t("editCollection") : t("newCollection"),
    });

    const errorEl = contentEl.createDiv({ cls: "opentube-modal-status", attr: {role:"status"} });

    new Setting(contentEl).setName(t("subName")).addText((text) => {
      text
        .setPlaceholder(t("subExample"))
        .setValue(this.name)
        .onChange((v) => {
          this.name = v;
        });
      window.setTimeout(() => text.inputEl.focus(), 20);
    });

    const excludedIds = this.editing
      ? this.store.getCollectionSubtreeIds(this.editing.id)
      : new Set<string>();

    new Setting(contentEl)
      .setName(t("subParent"))
      .setDesc(t("subNest"))
      .addDropdown((dropdown) => {
        dropdown.addOption("", t("subRoot"));
        for (const col of this.store.listCollections()) {
          if (excludedIds.has(col.id)) continue;
          dropdown.addOption(col.id, this.store.getCollectionPath(col.id));
        }
        dropdown.setValue(this.parentId ?? "");
        dropdown.onChange((val) => {
          this.parentId = val || null;
        });
      });

    const footer = new Setting(contentEl);
    if (this.editing) {
      footer.addButton((btn) =>
        btn
          .setButtonText(t("subDelete"))
          .setClass("mod-warning")
          .onClick(async () => {
            try { await this.store.deleteCollection(this.editing!.id); } catch (e) { new Notice(String(e)); return; }
            new Notice(formatMessage("subDeleted",{name:this.editing!.name}));
            this.close();
          }),
      );
    }

    footer
      .addButton((btn) => btn.setButtonText(t("cancelAction")).onClick(() => this.close()))
      .addButton((btn) =>
        btn
          .setButtonText(this.editing ? t("save") : t("subCreate"))
          .setCta()
          .onClick(async () => {
            try {
              if (!this.name.trim()) {
                errorEl.setText(t("subRequired"));
                errorEl.addClass("is-error");
                return;
              }
              if (this.editing) {
                await this.store.renameCollection(this.editing.id, this.name);
                if (this.editing.parentId !== this.parentId) {
                  await this.store.moveCollection(this.editing.id, this.parentId);
                }
                new Notice(formatMessage("subUpdated",{name:this.name.trim()}));
              } else {
                await this.store.createCollection(this.name, this.parentId);
                new Notice(formatMessage("subCreated",{name:this.name.trim()}));
              }
              this.close();
            } catch (error) {
              errorEl.setText(error instanceof Error ? error.message : String(error));
              errorEl.addClass("is-error");
            }
          }),
      );
  }
}

export class ChannelSettingsModal extends Modal {
  private title: string;
  private collectionIds: string[];
  private readonly initialCollectionIds: string[];
  private includeText: string;
  private excludeText: string;
  private previewedFilterSig: string;
  private excludeShorts: boolean;
  private paused: boolean;
  private favorite: boolean;

  constructor(
    app: App,
    private readonly store: OpenTubeStore,
    private readonly refreshService: RefreshService,
    private readonly channel: Channel,
    private readonly resolver: ChannelResolver,
    private readonly select: (id: string) => void,
  ) {
    super(app);
    this.title = channel.title;
    const cols = typeof store.getData === "function" ? store.getData().collections : undefined;
    this.collectionIds = getChannelCollectionIds(channel, cols);
    this.initialCollectionIds = [...this.collectionIds];
    this.includeText = formatFilterTerms(channel.includeTerms);
    this.excludeText = formatFilterTerms(channel.excludeTerms);
    this.previewedFilterSig = JSON.stringify([
      parseFilterTerms(channel.includeTerms),
      parseFilterTerms(channel.excludeTerms),
    ]);
    this.excludeShorts = channel.excludeShorts;
    this.paused = Boolean(channel.paused);
    this.favorite = Boolean(channel.favorite);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    const playlist = isPlaylist(this.channel.id);
    contentEl.createEl("h2", { text: formatMessage(playlist ? "subPlaylist" : "subSettings",{name:this.channel.title}) });
    const metaEl = contentEl.createDiv({ cls: "opentube-modal-meta" });
    metaEl.createDiv({ text: formatMessage(playlist ? "subPlaylistId" : "subId",{id:this.channel.id}) });
    const original = this.channel.handle ? "https://www.youtube.com/" + this.channel.handle : this.channel.url;
    let source = original;
    new Setting(contentEl).setName(t(playlist ? "subPlaylistUrl" : "subUrl"))
      .setDesc(t(playlist ? "subPlaylistHint" : "subChange"))
      .addText(field => {
        field.inputEl.setAttribute("aria-label", t(playlist ? "subPlaylistUrl" : "subLink"));
        field.inputEl.addEventListener("focus", () => field.inputEl.select());
        field.setValue(source).onChange(value => { source = value.trim(); });
      });
    if (this.channel.lastError) {
      metaEl.createDiv({
        cls: "opentube-error-banner",
        text: formatMessage("subLast",{count:this.channel.consecutiveFailures,error:this.channel.lastError ?? ""}),
      });
    }

    new Setting(contentEl).setName(t("subDisplay")).addText((text) => {
      text.setValue(this.title).onChange((v) => {
        this.title = v;
      });
    });

    renderCollectionMembershipPicker(contentEl, this.store, this.collectionIds, (ids) => {
      this.collectionIds = ids;
    });

    contentEl.createEl("h3", { text: t("filterTitleHeading") });
    new Setting(contentEl)
      .setName(t("filterInclude"))
      .setDesc(t("filterIncludeHint"))
      .addText((field) => {
        field.inputEl.setAttribute("aria-label", t("filterInclude"));
        field
          .setPlaceholder(t("filterIncludePlaceholder"))
          .setValue(this.includeText)
          .onChange((val) => {
            this.includeText = val;
          });
      });

    new Setting(contentEl)
      .setName(t("filterExclude"))
      .setDesc(t("filterExcludeHint"))
      .addText((field) => {
        field.inputEl.setAttribute("aria-label", t("filterExclude"));
        field
          .setPlaceholder(t("filterExcludePlaceholder"))
          .setValue(this.excludeText)
          .onChange((val) => {
            this.excludeText = val;
          });
      });

    const filterPreviewEl = contentEl.createDiv({
      cls: "opentube-modal-status ot-filter-preview",
      attr: { role: "status" },
    });
    const currentFilterSig = () =>
      JSON.stringify([parseFilterTerms(this.includeText), parseFilterTerms(this.excludeText)]);
    const renderFilterPreview = (requireSecondConfirm = false) => {
      const includeTerms = parseFilterTerms(this.includeText);
      const excludeTerms = parseFilterTerms(this.excludeText);
      this.previewedFilterSig = JSON.stringify([includeTerms, excludeTerms]);
      if (typeof this.store.getData !== "function") return;
      const preview = previewChannelFilter(this.store.getData(), this.channel.id, {
        includeTerms,
        excludeTerms,
      });
      const summary = formatMessage("filterPreviewSummary", {
        total: preview.total,
        visible: preview.visible,
        hidden: preview.hidden,
        kept: preview.protectedKept + preview.manualKept,
      });
      const sample =
        preview.hidden > 0
          ? " " +
            formatMessage("filterPreviewHiddenSample", {
              titles: preview.hiddenVideos
                .slice(0, 5)
                .map((v) => v.title)
                .join(", "),
            })
          : " " + t("filterPreviewNoneHidden");
      const prompt = requireSecondConfirm ? " " + t("filterPreviewRequired") : "";
      filterPreviewEl.setText(summary + sample + prompt);
    };

    new Setting(contentEl).addButton((btn) =>
      btn.setButtonText(t("filterPreviewBtn")).onClick(() => {
        renderFilterPreview(false);
      }),
    );

    if (!playlist) new Setting(contentEl)
      .setName(t("subShorts"))
      .setDesc(t("subShortsHelp"))
      .addToggle((toggle) => {
        toggle.setValue(this.excludeShorts).onChange((val) => {
          this.excludeShorts = val;
        });
      });

    new Setting(contentEl)
      .setName(t(playlist ? "subPlaylistFavorite" : "subFavorite"))
      .setDesc(t("subPin"))
      .addToggle(toggle => toggle.setValue(this.favorite).onChange(value => { this.favorite = value; }));

    let intervalMinutes = this.channel.intervalMinutes;
    new Setting(contentEl).setName(t("subInterval"))
      .setDesc(this.store.getSettings().autoRefreshEnabled ? t("subRunning") : t("subOff"))
      .addDropdown(d => {
        d.addOption("", formatMessage("subDefault",{minutes:this.store.getSettings().refreshIntervalMinutes}));
        for (const n of new Set([5,10,15,30,60,120,360,720,1440,...(intervalMinutes ? [intervalMinutes] : [])]))
          d.addOption(String(n), n < 60 ? n + " min" : n + " min (" + (n/60) + " h)");
        d.setValue(String(intervalMinutes ?? "")).onChange(v => {intervalMinutes = Number(v) || undefined;});
      });
    new Setting(contentEl)
      .setName(t("subPause"))
      .setDesc(t("subSkip"))
      .addToggle((toggle) => {
        toggle.setValue(this.paused).onChange((val) => {
          this.paused = val;
        });
      });

    new Setting(contentEl)
      .addButton((btn) =>
        btn
          .setButtonText(t(playlist ? "subPlaylistRemove" : "subRemove"))
          .setClass("mod-warning")
          .onClick(async () => {
            try { await this.store.removeChannel(this.channel.id, false); } catch (e) { new Notice(String(e)); return; }
            new Notice(
              formatMessage("subRemoved",{name:this.channel.title}),
            );
            this.close();
          }),
      )
      .addButton(b => b.setButtonText(t("subOnly")).onClick(async () => {
        if (source !== original) { new Notice(t("subVerify")); return; }
        if (currentFilterSig() !== this.previewedFilterSig) {
          renderFilterPreview(true);
          new Notice(t("filterPreviewRequired"));
          return;
        }
        const includeTerms = parseFilterTerms(this.includeText);
        const excludeTerms = parseFilterTerms(this.excludeText);
        await this.store.updateChannel(this.channel.id, {
          title: this.title,
          collectionId: this.collectionIds[0] ?? null,
          collectionIds: this.collectionIds,
          includeTerms,
          excludeTerms,
          intervalMinutes,
          excludeShorts: this.excludeShorts,
          paused: this.paused,
          favorite: this.favorite,
        });
        this.close();
      }))
      .addButton(b => b.setDisabled(playlist).setButtonText(t("subHistory")).onClick(() => {
        new HistoryModal(this.app, this.store, this.channel, this.refreshService).open();
      }))
      .addButton(b => b.setButtonText(t("subRefresh")).setCta().onClick(async () => {
        if (currentFilterSig() !== this.previewedFilterSig) {
          renderFilterPreview(true);
          new Notice(t("filterPreviewRequired"));
          return;
        }
        b.setDisabled(true);
        try {
          const changed = source !== original;
          const target = changed ? await this.resolver.resolve(source, {
            excludeShorts: this.excludeShorts, timeoutMs: this.store.getSettings().requestTimeoutMs,
          }) : undefined;
          const id = target?.channelId ?? this.channel.id;
          if (this.refreshService.getRuntimeState().activeChannelIds.has(id)) {
            new Notice(t("subWait"));
            return;
          }
          const previous = this.store.getChannel(id);
          // Opening another existing subscription must not change its feed.
          const excludeShorts = previous && id !== this.channel.id
            ? previous.excludeShorts : target?.excludeShorts ?? this.excludeShorts;
          const oldMode = previous?.excludeShorts;
          if (!previous) {
            await this.store.addChannel({
              id,
              title: target!.title,
              handle: target!.handle,
              excludeShorts,
              ...(this.collectionIds.length > 0
                ? { collectionIds: this.collectionIds, collectionId: this.collectionIds[0] }
                : {}),
            });
          } else if (excludeShorts !== oldMode) {
            await this.store.updateChannel(id, {excludeShorts});
          }
          let result;
          try {
            result = await this.refreshService.refreshChannel(id);
            if (!result.ok) throw Error(result.error || t("subFailed"));
          } catch (error) {
            if (!previous) await this.store.removeChannel(id, false);
            else if (oldMode !== excludeShorts) await this.store.updateChannel(id, {excludeShorts:oldMode});
            throw error;
          }
          if (id === this.channel.id) {
            const collectionsChanged =
              JSON.stringify(this.collectionIds) !== JSON.stringify(this.initialCollectionIds);
            const includeTerms = parseFilterTerms(this.includeText);
            const excludeTerms = parseFilterTerms(this.excludeText);
            const filtersEdited =
              JSON.stringify(includeTerms) !== JSON.stringify(this.channel.includeTerms ?? []) ||
              JSON.stringify(excludeTerms) !== JSON.stringify(this.channel.excludeTerms ?? []);
            await this.store.updateChannel(id, {
              title: this.title,
              collectionId: this.collectionIds[0] ?? null,
              ...(collectionsChanged || Array.isArray(this.channel.collectionIds)
                ? { collectionIds: this.collectionIds }
                : {}),
              ...(filtersEdited || this.channel.includeTerms || this.channel.excludeTerms
                ? { includeTerms, excludeTerms }
                : {}),
              intervalMinutes,
              paused: this.paused,
              favorite: this.favorite,
              handle: target?.handle,
            });
          }
          this.select(id);
          new Notice(formatMessage("refreshDone",{channel:result.channelTitle,count:result.newVideosCount}));
          this.close();
        } catch (e) { new Notice(e instanceof Error ? e.message : t("subFailed")); }
        finally { b.setDisabled(false); }
      }));
  }
}

const germanCounts = {
  "new channel": ["neuer Kanal", "neue Kanäle"],
  "new video": ["neues Video", "neue Videos"],
  "status conflict": ["Statuskonflikt", "Statuskonflikte"],
  "channel filter conflict": ["abweichender Kanalfilter", "abweichende Kanalfilter"],
  "collection membership conflict": ["abweichende Sammlungszuordnung", "abweichende Sammlungszuordnungen"],
  "new collection": ["neue Sammlung", "neue Sammlungen"],
  "new course": ["neuer Kurs", "neue Kurse"],
  "course order conflict": ["abweichende Kursreihenfolge", "abweichende Kursreihenfolgen"],
  "restored note": ["wiederhergestellte Notiz", "wiederhergestellte Notizen"],
  "restored note link": ["wiederhergestellte Notizverknüpfung", "wiederhergestellte Notizverknüpfungen"],
  "note link": ["Notizverknüpfung", "Notizverknüpfungen"],
  "existing video": ["vorhandenes Video", "vorhandene Videos"],
  channel: ["Kanal", "Kanäle"], video: ["Video", "Videos"],
  course: ["Kurs", "Kurse"],
  collection: ["Sammlung", "Sammlungen"], duplicate: ["Duplikat", "Duplikate"],
};
function importCount(n: number, label: keyof typeof germanCounts, locale?: string) {
  const isDe = locale !== undefined ? /^de(?:[-_]|$)/i.test(locale) : uiLocale() === "de";
  const word = isDe ? germanCounts[label][n === 1 ? 0 : 1] : label + (n === 1 ? "" : "s");
  return n + " " + word;
}

export function formatBackupResultMessage(res: JsonImportResult, locale?: string): string {
  return formatMessage(
    "backupResult",
    {
      channels: importCount(res.channelsAdded, "channel", locale),
      videos: importCount(res.videosAdded, "video", locale),
      courses: importCount(res.coursesAdded ?? 0, "course", locale),
      restoredCourses: importCount(res.coursesRestored ?? 0, "course", locale),
      notes: importCount(res.notesRestored ?? 0, "note link", locale),
      existing: importCount(res.videosSkippedDuplicate, "existing video", locale),
    },
    locale,
  );
}

export class ImportExportModal extends Modal {
  constructor(
    app: App,
    private readonly store: OpenTubeStore,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    contentEl.createEl("h2", { text: t("libraryTransfer") });
    contentEl.createEl("p", {
      cls: "opentube-modal-desc",
      text: t("libraryTransferHelp"),
    });

    pocketTubePanel(contentEl,this.store);

    new Setting(contentEl)
      .setName(t("exportLibraryTitle"))
      .setDesc(t("exportLibraryDesc"))
      .addButton((btn) =>
        btn.setButtonText(t("jsonDownload")).setCta().onClick(() => {
          const json = exportLibraryJson(this.store.getData());
          this.triggerDownload(
            json,
            `opentube-backup-${new Date().toISOString().slice(0, 10)}.json`,
            "application/json",
          );
          new Notice(t("jsonDownloaded"));
        }),
      );

    new Setting(contentEl)
      .setName(t("exportOpmlTitle"))
      .setDesc(t("exportOpmlDesc"))
      .addButton((btn) =>
        btn.setButtonText(t("opmlDownload")).onClick(() => {
          const opml = exportSubscriptionsOpml(this.store.getData());
          this.triggerDownload(
            opml,
            `opentube-subscriptions-${new Date().toISOString().slice(0, 10)}.opml`,
            "text/xml",
          );
          new Notice(t("opmlDownloaded"));
        }),
      );

    let overwriteStatus = false;
    new Setting(contentEl)
      .setName(t("overwriteViewing"))
      .setDesc(t("overwriteHelp"))
      .addToggle((toggle) => {
        toggle.setValue(false).onChange((v) => {
          overwriteStatus = v;
          reset();
        });
      });

    let restoreCourseOrder = false;
    new Setting(contentEl)
      .setName(t("restoreCourseOrder"))
      .setDesc(t("restoreCourseOrderHelp"))
      .addToggle((toggle) => {
        toggle.setValue(false).onChange((v) => {
          restoreCourseOrder = v;
          reset();
        });
      });

    let restoreChannelSettings = false;
    new Setting(contentEl)
      .setName(t("restoreChannelSettings"))
      .setDesc(t("restoreChannelSettingsHelp"))
      .addToggle((toggle) => {
        toggle.setValue(false).onChange((v) => {
          restoreChannelSettings = v;
          reset();
        });
      });

    const importTextArea = contentEl.createEl("textarea", {
      cls: "opentube-import-textarea",
      attr: {
        rows: "8",
        "aria-label": t("importLabel"),
        placeholder: t("importPlaceholder"),
      },
    });

    const fileInput = contentEl.createEl("input", {
      type: "file",
      attr: { accept: ".json,.opml,.xml,.csv", "aria-label":t("importFile") },
      cls: "opentube-file-input",
    });

    let reviewed: string | undefined;
    let validatePreview: (() => void) | undefined;
    let reading = false;
    const reset = () => {
      reviewed = undefined;
      validatePreview = undefined;
      statusEl.setText("");
      statusEl.removeClass("is-error");
      submit.setButtonText(t("reviewImport"));
    };
    let submit: import("obsidian").ButtonComponent;
    importTextArea.addEventListener("input", reset);
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      reset();
      if (/\.(?:csv|xml|opml)$/i.test(file.name) && file.size > 32_000_000) {
        statusEl.setText(t("largeSubscription"));
        importTextArea.value = "";
        return;
      }
      reading = true;
      fileInput.disabled = importTextArea.disabled = true;
      importTextArea.value = "";
      const reader = new FileReader();
      reader.onloadend = () => {
        reading = false;
        fileInput.disabled = importTextArea.disabled = false;
      };
      reader.onerror = () => statusEl.setText(t("importReadFailed"));
      reader.onload = () => {
        importTextArea.value = typeof reader.result === "string" ? reader.result : "";
      };
      reader.readAsText(file);
    });

    const statusEl = contentEl.createDiv({ cls: "opentube-modal-status", attr: {role:"status"} });
    if (this.store.recovery) {
      const area = contentEl.createEl("details");
      area.createEl("summary", {text:t("localCopies")});
      area.createEl("p",{text:t("localCopiesHelp")});
      void this.store.recovery.list().then(slots => {
        if (!slots.length) area.createEl("p",{text:t("noCopies")});
        for (const slot of slots) {
          area.createEl("button",{text:t("copyLoad") + new Date(slot.time).toLocaleString(uiLocale())}).onclick = async () => {
            if (reading) return;
            reading = true;
            fileInput.disabled = importTextArea.disabled = true;
            reset();
            try {
              importTextArea.value = await slot.read();
              statusEl.setText(t("copyLoaded"));
            } catch { statusEl.setText(t("copyReadFailed")); }
            finally { reading = fileInput.disabled = importTextArea.disabled = false; }
          };
        }
      }).catch(() => area.createEl("p",{text:t("copyListFailed")}));
    }

    new Setting(contentEl)
      .addButton((btn) => btn.setButtonText(t("transferClose")).onClick(() => this.close()))
      .addButton((btn) => {
        submit = btn;
        btn
          .setButtonText(t("reviewImport"))
          .setCta()
          .onClick(async () => {
            if (reading) return;
            const raw = importTextArea.value.trim();
            if (!raw) {
              statusEl.setText(t("transferEmpty"));
              statusEl.addClass("is-error");
              return;
            }
            btn.setDisabled(true);
            statusEl.removeClass("is-error");
            let message: string;
            try {
              if (raw.startsWith("{")) {
                if (reviewed !== raw) {
                  const review = reviewBackup(this.store,raw);
                  const preview = review.counts;
                  validatePreview = review.validate;
                  const summaryParts = [
                    importCount(preview.channels, "new channel"),
                    importCount(preview.videos, "new video"),
                    importCount(preview.conflicts, "status conflict"),
                  ];
                  if (review.filterConflicts > 0) {
                    summaryParts.push(importCount(review.filterConflicts, "channel filter conflict"));
                  }
                  if (review.membershipConflicts > 0) {
                    summaryParts.push(importCount(review.membershipConflicts, "collection membership conflict"));
                  }
                  if (review.courses > 0) summaryParts.push(importCount(review.courses, "new course"));
                  if (review.courseOrders > 0) summaryParts.push(importCount(review.courseOrders, "course order conflict"));
                  if (review.notes > 0) summaryParts.push(importCount(review.notes, "restored note link"));
                  const channelInfo = review.channelConflicts > 0
                    ? " " + (restoreChannelSettings ? t("useBackupChannelSettings") : t("keepChannelSettings"))
                    : "";
                  const orderInfo = review.courseOrders > 0
                    ? " " + (restoreCourseOrder ? t("useBackupCourseOrder") : t("keepCourseOrder"))
                    : "";
                  statusEl.setText(`${summaryParts.join(" · ")}. ` +
                    (overwriteStatus ? t("useBackup") : t("keepLocal")) +
                    channelInfo +
                    orderInfo +
                    t("untouchedFiles"));
                  reviewed = raw;
                  btn.setButtonText(t("mergeLibrary"));
                  return;
                }
                const res = await importLibraryJson(this.store, raw, {
                  overwriteExistingStatus: overwriteStatus,
                  restoreCourseOrder,
                  restoreChannelSettings,
                  validatePreview,
                });
                message = formatBackupResultMessage(res);
              } else if (raw.startsWith("<")) {
                if (reviewed !== raw) {
                  const { result, channels } = previewSubscriptionsOpml(this.store, raw);
                  const examples = Array.from(channels.values()).slice(0, 3).map(c => c.title);
                  const changed = result.channelsAdded || result.collectionsAdded;
                  statusEl.setText([importCount(result.channelsAdded, "new channel"), importCount(result.collectionsAdded, "new collection"),
                    importCount(result.channelsSkippedDuplicate, "duplicate"), formatMessage("opmlSkipped",{count:result.invalidOutlinesSkipped})].join(" · ") + ". " +
                    (examples.length ? t("previewPrefix") + examples.join(", ") : changed ? t("onlyGroups") : t("nothingToImport")));
                  if (changed) {
                    reviewed = raw;
                    btn.setButtonText(t("confirmOpml"));
                  }
                  return;
                }
                const res = await importSubscriptionsOpml(this.store, raw);
                message = formatMessage("opmlResult",{channels:importCount(res.channelsAdded,"channel"),groups:importCount(res.collectionsAdded,"collection"),duplicates:importCount(res.channelsSkippedDuplicate,"duplicate"),skipped:res.invalidOutlinesSkipped});
              } else if (reviewed !== raw) {
                const { channels, duplicates, invalid, reasons } = previewSubscriptionsCsv(this.store, raw);
                const examples = Array.from(channels.values()).slice(0, 3).map(c => c.title);
                statusEl.setText(formatMessage("csvPreview",{count:channels.size,duplicates:importCount(duplicates,"duplicate"),invalid}) +
                  (invalid ? " " + formatMessage("csvReasons", reasons) : "") +
                  (examples.length ? " " + t("previewPrefix") + examples.join(", ") : " " + t("nothingToImport")));
                if (channels.size) {
                  reviewed = raw;
                  btn.setButtonText(formatMessage("csvConfirm",{count:importCount(channels.size,"channel")}));
                }
                return;
              } else {
                const count = await importSubscriptionsCsv(this.store, raw);
                message = formatMessage("csvResult",{count:importCount(count,"channel")});
              }
              new Notice(this.store.hasSaveError
                ? t("transferRetry")
                : message);
              this.close();
            } catch (error) {
              reset();
              statusEl.setText(error instanceof StaleBackupPreview ? t("recheckBackup") :
                error instanceof Error ? error.message : String(error));
              statusEl.addClass("is-error");
            } finally {
              btn.setDisabled(false);
            }
          });
      });
  }

  private triggerDownload(content: string, filename: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = this.contentEl.ownerDocument.body.createEl("a");
    a.href = url;
    a.download = filename;
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export interface VideoDetailCallbacks {
  drafts: VideoDrafts;
  checkEntry?(entry: string): Promise<boolean>;
  onMetadata(format?: Format, seconds?: number): Promise<void>;
  onTranscript?(video: VideoItem): void;
  onDownloadTranscript?(video: VideoItem): Promise<unknown> | void;
  onFilterOverrideChange?(video: VideoItem, override: VideoFilterOverride | null): Promise<void>;
  onChoosePlayer(video: VideoItem): void;
  onStatusChange(video: VideoItem, status: WatchStatus): Promise<void>;
  onToggleWatchLater(video: VideoItem): Promise<void>;
  onCreateOrOpenNote(video: VideoItem, personalNotes?: string): Promise<void>;
  onSaveToOpenMarks(video: VideoItem): Promise<void>;
  onRemoveBookmark(video: VideoItem): void;
}

export class VideoDetailModal extends Modal {
  private detach?: () => void;

  onClose() { this.detach?.(); this.contentEl.empty(); }


  constructor(
    app: App,
    private readonly video: VideoItem,
    private readonly callbacks: VideoDetailCallbacks,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    contentEl.createEl("h2", { text: this.video.title });

    contentEl.createEl("h3", { text: t("notes") });
    const timestamp = contentEl.createEl("input", {
      type:"text", attr: {placeholder:t("timeExample"), "aria-label":t("optionalTime")},
    });
    const notesArea = contentEl.createEl("textarea", {
      cls: "ot-video-notes",
      attr: { rows: "10", "aria-label":t("noteText"), placeholder:t("noteHint") },
    });

    const draft = this.callbacks.drafts.bind(this.video.id,timestamp,notesArea);
    const detachIpad = ipadEditor(contentEl);
    this.detach = () => {
      detachIpad();
      draft.detach();
    };
    let saveBtn: import("obsidian").ButtonComponent | undefined;
    const submitNote = async () => {
      if (!saveBtn) return;
      saveBtn.setDisabled(true);
      try {
        draft.update();
        await this.callbacks.drafts.save(this.video.id, entry=>this.callbacks.onCreateOrOpenNote(this.video,entry));
        syncReview();
        if (!notesArea.value && !timestamp.value && notesArea.isConnected) {
          dismissTouchKeyboard(notesArea);
          dismissTouchKeyboard(timestamp);
          this.close();
        }
      } catch (error) {
        syncReview();
        new Notice(error instanceof Error ? error.message : String(error));
      } finally { saveBtn.setDisabled(false); }
    };
    new Setting(contentEl)
      .addButton((btn) => {
        saveBtn = btn;
        btn
          .setButtonText(this.video.notePath ? t("append") : t("create"))
          .setCta()
          .onClick(submitNote);
      });
    notesArea.onkeydown = (evt) => {
      if ((evt.metaKey || evt.ctrlKey) && !evt.shiftKey && !evt.altKey && !evt.isComposing && evt.key === "Enter") {
        evt.preventDefault();
        if (!evt.repeat) void submitNote();
      }
    };
    const details = contentEl.createEl("details",{cls:"ot-metadata"});
    details.createEl("summary",{text:t("details") + " · " + t("detailFormat")});
    const meta = details.createDiv({ cls: "opentube-modal-meta" });
    meta.createDiv({ text: formatMessage("detailChannel",{name:this.video.channelTitle}) });
    meta.createDiv({ text: formatMessage("detailPublished",{date:new Date(this.video.publishedAt).toLocaleString(uiLocale())}) });
    meta.createDiv({ text: `URL: ${this.video.url}` });
    meta.createDiv({
      text: [
        formatMessage("detailStatus",{status:statusLabel(this.video.watchStatus)}),
        this.video.watchLater && t("watchLater"),
        !this.video.inLatestFeed && t("detailArchived"),
      ].filter(Boolean).join(" • "),
    });

    let format = this.video.format;
    let duration = this.video.durationSeconds ? clock(this.video.durationSeconds) : "";
    new Setting(details).setName(t("detailFormat"))
      .setDesc(t("detailHint"))
      .addDropdown(d => d.addOption("",t("detailAuto")).addOption("video",t("detailVideo")).addOption("short",t("short"))
        .addOption("live",t("live")).setValue(format ?? "").onChange(v => {format = validFormat(v);}))
      .addText(field => {field.inputEl.setAttribute("aria-label",t("detailDuration")); field.setPlaceholder("12:34").setValue(duration)
        .onChange(v => {duration = v.trim();});})
      .addButton(b => b.setButtonText(t("apply")).onClick(async () => {
        const seconds = parseDuration(duration);
        if (duration && !seconds) { new Notice(t("detailInvalid")); return; }
        await this.callbacks.onMetadata(format,seconds);
        new Notice(t("detailSaved"));
      }));

    if (this.video.description) {
      details.createEl("h3", { text: t("detailDesc") });
      details.createEl("pre", {
        cls: "opentube-detail-desc",
        text: this.video.description,
      });
    }

    if (this.callbacks.onTranscript) {
      const trSetting = new Setting(contentEl)
        .setName(t("transcript"))
        .setDesc(t("importHint"))
        .addButton(b => b.setButtonText(t("transcript")).onClick(() => this.callbacks.onTranscript?.(this.video)));
      if (this.callbacks.onDownloadTranscript) {
        trSetting.addButton(b =>
          b.setButtonText(t("downloadTranscript")).onClick(() => {
            void this.callbacks.onDownloadTranscript?.(this.video);
          }),
        );
      }
    }
    const syncReview = showDraftReview(contentEl,this.callbacks.drafts,this.video.id,this.callbacks.checkEntry?.bind(this.callbacks));
    timestamp.oninput = notesArea.oninput = () => {
      draft.update();
      syncReview();
    };
    contentEl.createEl("small",{text:this.callbacks.drafts.enabled ? t("recoveryActive") : t("memory")});
    researchTools(contentEl,notesArea,() => {
      draft.update();
      syncReview();
    });
    if (this.callbacks.onFilterOverrideChange) {
      new Setting(contentEl)
        .setName(t("detailVisibility"))
        .addDropdown((dd) => {
          dd.addOption("", t("visibilityAuto"));
          dd.addOption("keep", t("keepVideo"));
          dd.addOption("hide", t("hideVideo"));
          dd.setValue(this.video.filterOverride ?? "");
          dd.onChange(async (val) => {
            const next = val === "keep" || val === "hide" ? val : null;
            await this.callbacks.onFilterOverrideChange?.(this.video, next);
          });
        });
    }
    new Setting(contentEl)
      .setName(t("detailViewing"))
      .setDesc(t("detailLocal"))
      .addDropdown((dd) => {
        dd.addOption("new", statusLabel("new"));
        dd.addOption("unwatched", statusLabel("unwatched"));
        dd.addOption("watching", statusLabel("watching"));
        dd.addOption("watched", statusLabel("watched"));
        dd.setValue(this.video.watchStatus);
        dd.onChange(async (val) => {
          await this.callbacks.onStatusChange(this.video, val as WatchStatus);
        });
      });

    new Setting(contentEl)
      .addButton((btn) =>
        btn
          .setButtonText(t("playWith"))
          .onClick(() => this.callbacks.onChoosePlayer(this.video)),
      )
      .addButton((btn) =>
        btn
          .setButtonText(this.video.watchLater ? t("removeLater") : t("watchLater"))
          .onClick(async () => {
            await this.callbacks.onToggleWatchLater(this.video);
            this.close();
          }),
      )
      .addButton((btn) =>
        btn
          .setButtonText(this.video.savedToOpenMarks ? t("detailRestore") : t("detailMarks"))
          .onClick(async () => {
            await this.callbacks.onSaveToOpenMarks(this.video);
            this.close();
          }),
      );
    if (this.video.savedToOpenMarks) {
      new Setting(contentEl).addButton(btn => btn.setButtonText(t("removeBookmark")).onClick(() => {
        this.close();
        this.callbacks.onRemoveBookmark(this.video);
      }));
    }
  }
}
