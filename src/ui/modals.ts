import { clock, parseDuration, validFormat, Format } from "../services/videoFormat";
import { HistoryModal } from "./historyModal";
import { timestampNote } from "../services/noteService";
import { importSubscriptionsCsv, previewSubscriptionsCsv } from "../storage/subscriptionsCsv";
import { App, Modal, Notice, Setting } from "obsidian";
import { Channel, Collection, VideoItem, WatchStatus } from "../types/models";
import { OpenTubeStore } from "../storage/store";
import { ChannelResolver } from "../network/channelResolver";
import { RefreshService } from "../services/refreshService";
import {
  exportLibraryJson,
  exportSubscriptionsOpml,
  importLibraryJson,
  previewBackup,
  importSubscriptionsOpml,
  previewSubscriptionsOpml,
} from "../storage/importExport";

export class AddChannelModal extends Modal {
  private input = "";
  private collectionId: string | null = null;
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

    contentEl.createEl("h2", { text: "Add YouTube Channel" });
    contentEl.createEl("p", {
      cls: "opentube-modal-desc",
      text: "Paste a YouTube channel URL, 24-character UC… channel ID, @handle, or public Atom feed URL. No Google account or API key is required.",
    });

    const statusEl = contentEl.createDiv({ cls: "opentube-modal-status" });

    new Setting(contentEl)
      .setName("Channel URL, ID, or @handle")
      .setDesc("Examples: @3Blue1Brown, https://www.youtube.com/channel/UC…, UC…")
      .addText((text) => {
        text
          .setPlaceholder("https://www.youtube.com/@handle or UC...")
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

    const collections = this.store.listCollections();
    new Setting(contentEl)
      .setName("Collection")
      .setDesc("Optional nested collection for organizing this channel.")
      .addDropdown((dropdown) => {
        dropdown.addOption("", "None (Uncategorized)");
        for (const col of collections) {
          dropdown.addOption(col.id, this.store.getCollectionPath(col.id));
        }
        dropdown.onChange((val) => {
          this.collectionId = val || null;
        });
      });

    new Setting(contentEl)
      .setName("Exclude YouTube Shorts")
      .setDesc("A /videos URL also selects this experimental long-form feed. Use a plain channel URL for all uploads.")
      .addToggle((toggle) => {
        toggle.setValue(this.excludeShorts).onChange((val) => {
          this.excludeShorts = val;
        });
      });

    new Setting(contentEl)
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton((btn) =>
        btn
          .setButtonText("Add & Refresh")
          .setCta()
          .onClick(() => void this.submit(statusEl)),
      );
  }

  private async submit(statusEl: HTMLElement): Promise<void> {
    if (this.busy) return;
    if (!this.input.trim()) {
      statusEl.setText("Please enter a channel URL, ID, or @handle.");
      statusEl.addClass("is-error");
      return;
    }

    this.busy = true;
    statusEl.removeClass("is-error");
    statusEl.setText("Resolving YouTube channel and verifying public Atom feed…");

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
        collectionId: this.collectionId ?? undefined,
      });

      const refreshResult = await this.refreshService.refreshChannel(channel.id);

      if (created && !refreshResult.ok) {
        await this.store.removeChannel(channel.id, false);
        statusEl.setText(
          `Could not verify channel Atom feed: ${refreshResult.error ?? "Unknown error"}`,
        );
        statusEl.addClass("is-error");
        return;
      }

      const finalTitle = this.store.getChannel(channel.id)?.title ?? channel.title;
      if (this.store.hasSaveError) {
        new Notice("Subscription changes are in memory only. Use Retry save on the dashboard.");
      } else if (!refreshResult.ok) {
        new Notice("This channel is already subscribed. Refresh failed. Your saved videos are still available.");
      } else if (created) {
        new Notice(
          `Added "${finalTitle}" (${refreshResult.newVideosCount} videos discovered).`,
        );
      } else {
        new Notice(`Channel "${finalTitle}" is already subscribed — refreshed feed.`);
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
      text: this.editing ? "Edit Collection" : "New Collection",
    });

    const errorEl = contentEl.createDiv({ cls: "opentube-modal-status" });

    new Setting(contentEl).setName("Collection Name").addText((text) => {
      text
        .setPlaceholder("e.g., Systems Engineering")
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
      .setName("Parent Collection")
      .setDesc("Nest inside another collection or leave at root level.")
      .addDropdown((dropdown) => {
        dropdown.addOption("", "None (Top-level)");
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
          .setButtonText("Delete")
          .setWarning()
          .onClick(async () => {
            try { await this.store.deleteCollection(this.editing!.id); } catch (e) { new Notice(String(e)); return; }
            new Notice(`Deleted collection "${this.editing!.name}".`);
            this.close();
          }),
      );
    }

    footer
      .addButton((btn) => btn.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((btn) =>
        btn
          .setButtonText(this.editing ? "Save" : "Create")
          .setCta()
          .onClick(async () => {
            try {
              if (!this.name.trim()) {
                errorEl.setText("Collection name is required.");
                errorEl.addClass("is-error");
                return;
              }
              if (this.editing) {
                await this.store.renameCollection(this.editing.id, this.name);
                if (this.editing.parentId !== this.parentId) {
                  await this.store.moveCollection(this.editing.id, this.parentId);
                }
                new Notice(`Updated collection "${this.name.trim()}".`);
              } else {
                await this.store.createCollection(this.name, this.parentId);
                new Notice(`Created collection "${this.name.trim()}".`);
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
  private collectionId: string | null;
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
    this.collectionId = channel.collectionId;
    this.excludeShorts = channel.excludeShorts;
    this.paused = Boolean(channel.paused);
    this.favorite = Boolean(channel.favorite);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    contentEl.createEl("h2", { text: `Channel Settings: ${this.channel.title}` });
    const metaEl = contentEl.createDiv({ cls: "opentube-modal-meta" });
    metaEl.createDiv({ text: `Channel ID: ${this.channel.id}` });
    const original = this.channel.handle ? "https://www.youtube.com/" + this.channel.handle : this.channel.url;
    let source = original;
    new Setting(contentEl).setName("Channel URL or @handle")
      .setDesc("A different channel opens separately and keeps this subscription. A /videos link selects the long-form feed.")
      .addText(t => {
        t.inputEl.setAttribute("aria-label", "Channel URL or handle");
        t.inputEl.addEventListener("focus", () => t.inputEl.select());
        t.setValue(source).onChange(value => { source = value.trim(); });
      });
    if (this.channel.lastError) {
      metaEl.createDiv({
        cls: "opentube-error-banner",
        text: `Last error (${this.channel.consecutiveFailures}x): ${this.channel.lastError}`,
      });
    }

    new Setting(contentEl).setName("Display Name").addText((text) => {
      text.setValue(this.title).onChange((v) => {
        this.title = v;
      });
    });

    new Setting(contentEl).setName("Collection").addDropdown((dropdown) => {
      dropdown.addOption("", "None (Uncategorized)");
      for (const col of this.store.listCollections()) {
        dropdown.addOption(col.id, this.store.getCollectionPath(col.id));
      }
      dropdown.setValue(this.collectionId ?? "");
      dropdown.onChange((val) => {
        this.collectionId = val || null;
      });
    });

    new Setting(contentEl)
      .setName("Exclude Shorts on refresh")
      .setDesc("Use the long-form playlist for future refreshes. Existing videos stay in your library.")
      .addToggle((toggle) => {
        toggle.setValue(this.excludeShorts).onChange((val) => {
          this.excludeShorts = val;
        });
      });

    new Setting(contentEl)
      .setName("Favorite channel")
      .setDesc("Pin this channel above collections in the library.")
      .addToggle(toggle => toggle.setValue(this.favorite).onChange(value => { this.favorite = value; }));

    let intervalMinutes = this.channel.intervalMinutes;
    new Setting(contentEl).setName("Refresh interval")
      .setDesc(this.store.getSettings().autoRefreshEnabled ? "Applies while Obsidian is running." : "Automatic refresh is off. Turn it on in OpenTube settings to use this schedule.")
      .addDropdown(d => {
        d.addOption("", "Default (" + this.store.getSettings().refreshIntervalMinutes + " min)");
        for (const n of new Set([5,10,15,30,60,120,360,720,1440,...(intervalMinutes ? [intervalMinutes] : [])]))
          d.addOption(String(n), n < 60 ? n + " min" : n + " min (" + (n/60) + " h)");
        d.setValue(String(intervalMinutes ?? "")).onChange(v => {intervalMinutes = Number(v) || undefined;});
      });
    new Setting(contentEl)
      .setName("Pause automatic refresh")
      .setDesc("Skip this channel during scheduled full-library refreshes.")
      .addToggle((toggle) => {
        toggle.setValue(this.paused).onChange((val) => {
          this.paused = val;
        });
      });

    new Setting(contentEl)
      .addButton((btn) =>
        btn
          .setButtonText("Remove Channel")
          .setWarning()
          .onClick(async () => {
            try { await this.store.removeChannel(this.channel.id, false); } catch (e) { new Notice(String(e)); return; }
            new Notice(
              `Removed "${this.channel.title}". Saved video history was preserved locally.`,
            );
            this.close();
          }),
      )
      .addButton(b => b.setButtonText("Save only").onClick(async () => {
        if (source !== original) { new Notice("Choose Save & Refresh to verify a changed URL."); return; }
        await this.store.updateChannel(this.channel.id, {title:this.title, collectionId:this.collectionId,
          intervalMinutes, excludeShorts:this.excludeShorts, paused:this.paused, favorite:this.favorite});
        this.close();
      }))
      .addButton(b => b.setButtonText("More history").onClick(() => {
        new HistoryModal(this.app, this.store, this.channel, this.refreshService).open();
      }))
      .addButton(b => b.setButtonText("Save & Refresh").setCta().onClick(async () => {
        b.setDisabled(true);
        try {
          const changed = source !== original;
          const target = changed ? await this.resolver.resolve(source, {
            excludeShorts: this.excludeShorts, timeoutMs: this.store.getSettings().requestTimeoutMs,
          }) : undefined;
          const id = target?.channelId ?? this.channel.id;
          if (this.refreshService.getRuntimeState().activeChannelIds.has(id)) {
            new Notice("Wait for the current refresh to finish, then save again.");
            return;
          }
          const excludeShorts = target?.excludeShorts ?? this.excludeShorts;
          const previous = this.store.getChannel(id);
          const oldMode = previous?.excludeShorts;
          if (!previous) {
            await this.store.addChannel({id, title: target!.title, handle:target!.handle,
              excludeShorts, collectionId:this.collectionId ?? undefined});
          } else if (excludeShorts !== oldMode) {
            await this.store.updateChannel(id, {excludeShorts});
          }
          const result = await this.refreshService.refreshChannel(id);
          if (!result.ok) {
            if (!previous) await this.store.removeChannel(id, false);
            else if (oldMode !== excludeShorts) await this.store.updateChannel(id, {excludeShorts:oldMode});
            throw Error(result.error || "Refresh failed");
          }
          if (id === this.channel.id) {
            await this.store.updateChannel(id, {title:this.title, collectionId:this.collectionId,
              intervalMinutes, paused:this.paused, favorite:this.favorite, handle:target?.handle});
          }
          this.select(id);
          new Notice(result.channelTitle + " refreshed. " + result.newVideosCount + " new videos.");
          this.close();
        } catch (e) { new Notice(e instanceof Error ? e.message : "Refresh failed"); }
        finally { b.setDisabled(false); }
      }));
  }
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

    contentEl.createEl("h2", { text: "Import & Export Library" });
    contentEl.createEl("p", {
      cls: "opentube-modal-desc",
      text: "Back up your entire OpenTube library (including viewing status and nested collections) as JSON, exchange subscriptions via OPML, or preview a YouTube subscriptions.csv file. CSV import saves channels locally. Manual or scheduled refreshes contact YouTube.",
    });

    new Setting(contentEl)
      .setName("Export Full Library (JSON)")
      .setDesc("Includes channels, nested collections, discovered videos, and local viewing statuses.")
      .addButton((btn) =>
        btn.setButtonText("Download JSON").setCta().onClick(() => {
          const json = exportLibraryJson(this.store.getData());
          this.triggerDownload(
            json,
            `opentube-backup-${new Date().toISOString().slice(0, 10)}.json`,
            "application/json",
          );
          new Notice("Exported OpenTube JSON backup.");
        }),
      );

    new Setting(contentEl)
      .setName("Export Subscriptions (OPML)")
      .setDesc("Exports channels and nested collections as standard OPML 2.0 XML.")
      .addButton((btn) =>
        btn.setButtonText("Download OPML").onClick(() => {
          const opml = exportSubscriptionsOpml(this.store.getData());
          this.triggerDownload(
            opml,
            `opentube-subscriptions-${new Date().toISOString().slice(0, 10)}.opml`,
            "text/xml",
          );
          new Notice("Exported OPML subscriptions.");
        }),
      );

    let overwriteStatus = false;
    new Setting(contentEl)
      .setName("Overwrite existing viewing status on JSON import")
      .setDesc("Off by default: preserves your current Watched/Watching/Watch Later state for already-known videos.")
      .addToggle((toggle) => {
        toggle.setValue(false).onChange((v) => {
          overwriteStatus = v;
          reset();
        });
      });

    const importTextArea = contentEl.createEl("textarea", {
      cls: "opentube-import-textarea",
      attr: {
        rows: "8",
        "aria-label": "Subscription or backup data",
        placeholder: "Paste subscriptions CSV, OpenTube JSON or OPML here, or choose a file below…",
      },
    });

    const fileInput = contentEl.createEl("input", {
      type: "file",
      attr: { accept: ".json,.opml,.xml,.csv", "aria-label":"Select a subscription or backup file" },
      cls: "opentube-file-input",
    });

    let reviewed: string | undefined;
    let reading = false;
    const reset = () => {
      reviewed = undefined;
      statusEl.setText("");
      statusEl.removeClass("is-error");
      submit.setButtonText("Preview import");
    };
    let submit: import("obsidian").ButtonComponent;
    importTextArea.addEventListener("input", reset);
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      reset();
      if (/\.(?:csv|xml|opml)$/i.test(file.name) && file.size > 32_000_000) {
        statusEl.setText("This subscription file is too large to preview.");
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
      reader.onerror = () => statusEl.setText("Couldn’t read this file.");
      reader.onload = () => {
        importTextArea.value = typeof reader.result === "string" ? reader.result : "";
      };
      reader.readAsText(file);
    });

    const statusEl = contentEl.createDiv({ cls: "opentube-modal-status", attr: {role:"status"} });
    if (this.store.recovery) {
      const area = contentEl.createEl("details");
      area.createEl("summary", {text:"Local recovery copies"});
      area.createEl("p",{text:"The three most recent backups are in the plugin folder. They include viewing history and may sync with your vault. Loading a copy only fills the preview field. Merge adds missing records and can restore statuses. It won’t undo additions or change notes."});
      void this.store.recovery.list().then(slots => {
        if (!slots.length) area.createEl("p",{text:"No recovery copies yet."});
        for (const slot of slots) {
          area.createEl("button",{text:"Load " + new Date(slot.time).toLocaleString()}).onclick = async () => {
            if (reading) return;
            reading = true;
            fileInput.disabled = importTextArea.disabled = true;
            reset();
            try {
              importTextArea.value = await slot.read();
              statusEl.setText("Recovery copy loaded. Choose Preview import.");
            } catch { statusEl.setText("Couldn’t read this copy. Try another."); }
            finally { reading = fileInput.disabled = importTextArea.disabled = false; }
          };
        }
      }).catch(() => area.createEl("p",{text:"Couldn’t list recovery copies."}));
    }

    new Setting(contentEl)
      .addButton((btn) => btn.setButtonText("Close").onClick(() => this.close()))
      .addButton((btn) => {
        submit = btn;
        btn
          .setButtonText("Preview import")
          .setCta()
          .onClick(async () => {
            if (reading) return;
            const raw = importTextArea.value.trim();
            if (!raw) {
              statusEl.setText("Paste CSV, JSON or OPML content, or select a file first.");
              statusEl.addClass("is-error");
              return;
            }
            btn.setDisabled(true);
            statusEl.removeClass("is-error");
            let message: string;
            try {
              if (raw.startsWith("{")) {
                if (reviewed !== raw) {
                  const preview = previewBackup(this.store,raw);
                  statusEl.setText(`${preview.channels} new channels · ${preview.videos} new videos · ${preview.conflicts} status conflicts. ` +
                    (overwriteStatus ? "Backup statuses will replace local ones." : "Local statuses will be kept.") +
                    " Vault settings and Markdown files stay unchanged.");
                  reviewed = raw;
                  btn.setButtonText("Merge backup");
                  return;
                }
                const res = await importLibraryJson(this.store, raw, {
                  overwriteExistingStatus: overwriteStatus,
                });
                message = `Imported ${res.channelsAdded} channels, ${res.videosAdded} videos (${res.videosSkippedDuplicate} existing videos).`;
              } else if (raw.startsWith("<")) {
                if (reviewed !== raw) {
                  const { result, channels } = previewSubscriptionsOpml(this.store, raw);
                  const examples = Array.from(channels.values()).slice(0, 3).map(c => c.title);
                  const changed = result.channelsAdded || result.collectionsAdded;
                  const count = (n: number, label: string) => `${n} ${label}${n === 1 ? "" : "s"}`;
                  statusEl.setText([count(result.channelsAdded, "new channel"), count(result.collectionsAdded, "new collection"),
                    count(result.channelsSkippedDuplicate, "duplicate"), `${result.invalidOutlinesSkipped} skipped`].join(" · ") + ". " +
                    (examples.length ? "Preview: " + examples.join(", ") : changed ? "Only collections will be added." : "Nothing to import."));
                  if (changed) {
                    reviewed = raw;
                    btn.setButtonText("Import subscriptions");
                  }
                  return;
                }
                const res = await importSubscriptionsOpml(this.store, raw);
                message = `Imported ${res.channelsAdded} channels and ${res.collectionsAdded} collections (${res.channelsSkippedDuplicate} duplicates, ${res.invalidOutlinesSkipped} skipped).`;
              } else if (reviewed !== raw) {
                const { channels, duplicates, invalid } = previewSubscriptionsCsv(this.store, raw);
                const examples = Array.from(channels.values()).slice(0, 3).map(c => c.title);
                statusEl.setText(`${channels.size} new · ${duplicates} duplicates · ${invalid} invalid.` +
                  (examples.length ? " Preview: " + examples.join(", ") : " Nothing to import."));
                if (channels.size) {
                  reviewed = raw;
                  btn.setButtonText(`Import ${channels.size} channels`);
                }
                return;
              } else {
                const count = await importSubscriptionsCsv(this.store, raw);
                message = `Added ${count} channels. Refresh to fetch recent uploads.`;
              }
              new Notice(this.store.hasSaveError
                ? "Import is in memory only. Use Retry save before closing Obsidian."
                : message);
              this.close();
            } catch (error) {
              statusEl.setText(error instanceof Error ? error.message : String(error));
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
    const a = this.contentEl.ownerDocument.createElement("a");
    a.href = url;
    a.download = filename;
    this.contentEl.ownerDocument.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export interface VideoDetailCallbacks {
  onMetadata(format?: Format, seconds?: number): Promise<void>;
  onChoosePlayer(video: VideoItem): void;
  onStatusChange(video: VideoItem, status: WatchStatus): Promise<void>;
  onToggleWatchLater(video: VideoItem): Promise<void>;
  onCreateOrOpenNote(video: VideoItem, personalNotes?: string): Promise<void>;
  onSaveToOpenMarks(video: VideoItem): Promise<void>;
}

export class VideoDetailModal extends Modal {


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

    const meta = contentEl.createDiv({ cls: "opentube-modal-meta" });
    meta.createDiv({ text: `Channel: ${this.video.channelTitle}` });
    meta.createDiv({ text: `Published: ${new Date(this.video.publishedAt).toLocaleString()}` });
    meta.createDiv({ text: `URL: ${this.video.url}` });
    meta.createDiv({
      text: `Status: ${this.video.watchStatus}${this.video.watchLater ? " • Watch Later" : ""}${this.video.inLatestFeed ? "" : " • Archived locally (dropped off recent feed)"}`,
    });

    let format = this.video.format;
    let duration = this.video.durationSeconds ? clock(this.video.durationSeconds) : "";
    new Setting(contentEl).setName("Format and duration")
      .setDesc("Correct a category or supply a missing time. Use m:ss or h:mm:ss.")
      .addDropdown(d => d.addOption("","Automatic").addOption("video","Video").addOption("short","Short")
        .addOption("live","Live").setValue(format ?? "").onChange(v => {format = validFormat(v);}))
      .addText(t => {t.inputEl.setAttribute("aria-label","Video duration"); t.setPlaceholder("12:34").setValue(duration)
        .onChange(v => {duration = v.trim();});})
      .addButton(b => b.setButtonText("Apply").onClick(async () => {
        const seconds = parseDuration(duration);
        if (duration && !seconds) { new Notice("Enter a positive duration like 12:34."); return; }
        await this.callbacks.onMetadata(format,seconds);
        new Notice("Video details saved.");
      }));

    if (this.video.description) {
      contentEl.createEl("h3", { text: "Description" });
      contentEl.createEl("pre", {
        cls: "opentube-detail-desc",
        text: this.video.description,
      });
    }

    contentEl.createEl("h3", { text: "Video notes" });
    const timestamp = contentEl.createEl("input", {
      type:"text", attr: {placeholder:"12:34 or 1:02:03", "aria-label":"Optional video timestamp"},
    });
    const notesArea = contentEl.createEl("textarea", {
      cls: "opentube-import-textarea",
      attr: { rows: "3", "aria-label":"Note text", placeholder:"Optional notes to append. Enter a timestamp above to link to that moment." },
    });

    new Setting(contentEl)
      .setName("Viewing Status")
      .setDesc("Local to Obsidian — does not sync with YouTube watch history.")
      .addDropdown((dd) => {
        dd.addOption("new", "New");
        dd.addOption("unwatched", "Unwatched");
        dd.addOption("watching", "Watching");
        dd.addOption("watched", "Watched");
        dd.setValue(this.video.watchStatus);
        dd.onChange(async (val) => {
          await this.callbacks.onStatusChange(this.video, val as WatchStatus);
        });
      });

    new Setting(contentEl)
      .addButton((btn) =>
        btn
          .setButtonText("Play with…")
          .setCta()
          .onClick(() => this.callbacks.onChoosePlayer(this.video)),
      )
      .addButton((btn) =>
        btn
          .setButtonText(this.video.watchLater ? "Remove Watch Later" : "Watch Later")
          .onClick(async () => {
            await this.callbacks.onToggleWatchLater(this.video);
            this.close();
          }),
      )
      .addButton((btn) =>
        btn
          .setButtonText(this.video.notePath ? "Append / Open Note" : "Create Note")
          .onClick(async () => {
            btn.setDisabled(true);
            try {
              const entry = timestampNote(this.video.id, timestamp.value, notesArea.value);
              await this.callbacks.onCreateOrOpenNote(this.video, entry);
              this.close();
            } catch (error) {
              new Notice(error instanceof Error ? error.message : String(error));
            } finally { btn.setDisabled(false); }
          }),
      )
      .addButton((btn) =>
        btn
          .setButtonText(this.video.savedToOpenMarks ? "Find or restore bookmark" : "Save to OpenMarks")
          .onClick(async () => {
            await this.callbacks.onSaveToOpenMarks(this.video);
            this.close();
          }),
      );
  }
}
