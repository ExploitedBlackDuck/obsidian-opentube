import { bookmarkPath, movedBookmark } from "./services/bookmarkFiles";
import { CaptionPrefsStore, type CaptionLanguage } from "./storage/captionPrefs";
import { DraftRecovery } from "./storage/draftRecovery";
import { actionMessage, formatMessage, t } from "./ui/i18n";
import { TranscriptModal } from "./ui/transcriptModal";
import { VideoDrafts } from "./services/drafts";
import {
  YtDlpCaptionDownloader,
  type CaptionDownloadResult,
} from "./services/ytDlpCaptions";
import { Recovery } from "./storage/recovery";
import { setup, shortcuts, privacy } from "./ui/tools";
import { Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { OpenTubeData, VideoItem } from "./types/models";
import { OpenTubeStore, StorageAdapter } from "./storage/store";
import { ObsidianHttpClient } from "./network/httpClient";
import { HostRateLimiter } from "./network/rateLimiter";
import { ChannelResolver } from "./network/channelResolver";
import { RefreshService, refreshDue } from "./services/refreshService";
import { NoteService, ObsidianVaultAdapter } from "./services/noteService";
import { openMarksAdapter, OpenMarksBridge, OpenMarksPluginApi } from "./services/openMarksBridge";
import { OPENTUBE_VIEW_TYPE, OpenTubeDashboardView } from "./ui/dashboardView";
import { OpenTubeSettingTab } from "./ui/settingsTab";
import { AddChannelModal, ImportExportModal } from "./ui/modals";

export default class OpenTubePlugin extends Plugin {
  readonly drafts = new VideoDrafts();
  captionPrefs!: CaptionPrefsStore;
  captionDownloader!: YtDlpCaptionDownloader;
  store!: OpenTubeStore;
  httpClient!: ObsidianHttpClient;
  rateLimiter!: HostRateLimiter;
  channelResolver!: ChannelResolver;
  refreshService!: RefreshService;
  noteService!: NoteService;
  openMarksBridge!: OpenMarksBridge;

  private unsubscribeSave?: () => void;
  private autoRefreshTimerId: number | null = null;
  private startupRefreshTimeoutId: number | null = null;

  async onload(): Promise<void> {
    const storageAdapter: StorageAdapter = {
      load: () => this.loadData(),
      save: (data: OpenTubeData) => this.saveData(data),
    };

    this.store = new OpenTubeStore(storageAdapter, new Recovery(this.app.vault.adapter,
      this.manifest.dir || this.app.vault.configDir + "/plugins/opentube"));
    await this.store.load();
    this.drafts.connect(new DraftRecovery(this.app,message=>{ new Notice(message,12000); }));
    this.unsubscribeSave = this.store.subscribe(({ kinds }) => {
      if (!kinds.has("save-state")) return;
      new Notice(this.store.hasSaveError
        ? "OpenTube couldn’t save changes. Keep Obsidian open and choose Retry save on the dashboard."
        : "OpenTube saved your changes.", 10000);
    });

    const settings = this.store.getSettings();
    this.httpClient = new ObsidianHttpClient({
      activity: this.store.activity,
      maxUnderlyingInFlight: settings.maxConcurrentRequests,
    });
    this.rateLimiter = new HostRateLimiter({
      maxConcurrentRequests: settings.maxConcurrentRequests,
      minHostRequestIntervalMs: settings.minHostRequestIntervalMs,
    });
    this.channelResolver = new ChannelResolver(this.httpClient, this.rateLimiter);
    this.refreshService = new RefreshService(
      this.store,
      this.httpClient,
      this.rateLimiter,
    );

    const vaultAdapter = new ObsidianVaultAdapter(this.app);
    this.noteService = new NoteService(vaultAdapter);
    this.captionPrefs = new CaptionPrefsStore(
      this.app,
    );
    this.captionDownloader = new YtDlpCaptionDownloader(
      () => vaultAdapter,
      () => this.captionPrefs.get(),
    );
    let pending = Promise.resolve();
    this.register(this.store.subscribe(({ syncWatchFields, affectedVideoIds }) => {
      if (!syncWatchFields || !affectedVideoIds) return;
      pending = pending.then(async () => {
        let failed = 0;
        for (const id of affectedVideoIds) {
          const video = this.store.getVideo(id);
          if (!video?.notePath) continue;
          try {
            await this.noteService.syncWatchFields(video);
          } catch {
            failed++;
          }
        }
        if (failed) new Notice(`OpenTube couldn't sync ${failed} linked note(s). Check the note path and properties, then use Open / Sync.`);
      });
    }));
    this.openMarksBridge = new OpenMarksBridge(vaultAdapter, () =>
      this.discoverOpenMarksPluginApi(),
    );

    // Wait for indexing before clearing links to files removed while the vault was closed.
    let disposed = false;
    this.register(() => { disposed = true; });
    this.app.workspace.onLayoutReady(() => {
      if (disposed) return;
      const vault = this.app.vault;
      const check = () => void this.store.reconcileBookmarks(ref =>
        bookmarkPath(ref) && !vault.getAbstractFileByPath(ref) ? null : ref);
      this.registerEvent(vault.on("delete", file => {
        void this.store.reconcileBookmarks(ref => movedBookmark(ref, file.path));
      }));
      this.registerEvent(vault.on("rename", (file, old) => {
        void this.store.reconcileBookmarks(ref => movedBookmark(ref, old, file.path));
      }));
      this.register(this.store.subscribe(({kinds}) => { if (kinds.has("all")) check(); }));
      check();
    });

    this.registerView(
      OPENTUBE_VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new OpenTubeDashboardView(leaf, this),
    );

    this.addRibbonIcon("play-circle", "Open OpenTube dashboard", () => {
      void this.activateDashboardView();
    });

    this.addCommand({
      id: "open-dashboard",
      name: "Open dashboard",
      callback: () => {
        void this.activateDashboardView();
      },
    });

    this.addCommand({id:"search-transcripts",name:"Search transcripts",callback:()=>new TranscriptModal(this).open()});
    this.addCommand({id:"import-transcript",name:"Import transcript",callback:()=>new TranscriptModal(this,undefined,true).open()});

    this.addCommand({
      id: "add-channel",
      name: "Add YouTube channel",
      callback: () => {
        new AddChannelModal(
          this.app,
          this.store,
          this.channelResolver,
          this.refreshService,
        ).open();
      },
    });

    this.addCommand({
      id: "refresh-all-channels",
      name: "Refresh all YouTube channels",
      callback: async () => {
        const summary = await this.refreshService.refreshAll();
        new Notice(
          `OpenTube refreshed ${summary.succeeded}/${summary.totalChannels} channels (${summary.newVideosTotal} new videos).`,
        );
      },
    });

    this.addCommand({
      id: "import-export-library",
      name: "Import or export library",
      callback: () => {
        new ImportExportModal(this.app, this.store).open();
      },
    });

    this.addCommand({
      id: "create-obsidian-base",
      name: "Create or locate video base",
      callback: async () => {
        await this.ensureVideoBase();
      },
    });

    this.addCommand({id:"setup",name:"Review first-run preferences",callback:() => setup(this)});
    this.addCommand({id:"privacy",name:"Show privacy and activity",callback:() => privacy(this)});
    this.addCommand({id:"shortcuts",name:"Show dashboard shortcuts",callback:() => shortcuts(this)});

    this.addSettingTab(new OpenTubeSettingTab(this.app, this));

    // Foreground-only automatic refresh scheduling
    this.rescheduleAutoRefresh();

    if (settings.autoRefreshEnabled && settings.refreshOnStartup) {
      this.startupRefreshTimeoutId = window.setTimeout(() => {
        const current = this.store.getSettings();
        if (current.autoRefreshEnabled && current.refreshOnStartup && this.store.listChannels().length > 0) {
          void this.checkForUploads(true);
        }
      }, 4000);
    }
  }

  onunload(): void {
    this.captionDownloader?.dispose();
    this.drafts.clear();
    this.clearAutoRefreshTimers();
    this.unsubscribeSave?.();
    void this.store?.flushSave();
  }

  canDownloadCaptions(): boolean {
    return Boolean(this.captionDownloader?.isAvailable());
  }

  async downloadVideoCaptions(
    video: Pick<VideoItem, "id" | "title">,
    options?: {
      signal?: AbortSignal;
      language?: CaptionLanguage;
      silentExists?: boolean;
    },
  ): Promise<CaptionDownloadResult> {
    const res = await this.captionDownloader.download(video.id, video.title, {
      signal: options?.signal,
      language: options?.language,
    });
    if (res.status === "exists") {
      if (!options?.silentExists) {
        new Notice(t("sameTranscript"));
      }
    } else {
      new Notice(
        formatMessage(
          res.source === "manual" ? "downloadedManual" : "downloadedAuto",
          { path: res.path },
        ),
      );
    }
    return res;
  }

  maybeAutoDownloadCaptionsOnOpen(
    video: Pick<VideoItem, "id" | "title">,
    onReady?: () => void,
  ): void {
    if (!this.captionDownloader?.shouldAutoDownloadOnOpen()) return;
    void this.downloadVideoCaptions(video, { silentExists: true })
      .then((res) => {
        if (res.status === "downloaded") {
          onReady?.();
        }
      })
      .catch((err: unknown) => {
        new Notice(actionMessage(err));
      });
  }

  private clearAutoRefreshTimers(): void {
    if (this.autoRefreshTimerId !== null) {
      window.clearInterval(this.autoRefreshTimerId);
      this.autoRefreshTimerId = null;
    }
    if (this.startupRefreshTimeoutId !== null) {
      window.clearTimeout(this.startupRefreshTimeoutId);
      this.startupRefreshTimeoutId = null;
    }
  }

  /**
   * Schedules automatic feed refresh ONLY while Obsidian is actively running.
   * Background notifications while Obsidian is closed are not supported.
   */
  private async checkForUploads(startup = false): Promise<void> {
    const settings = this.store.getSettings();
    if (!settings.autoRefreshEnabled || this.refreshService.getRuntimeState().isGlobalRefreshing) return;
    const now = Date.now();
    if (!startup && !this.store.listChannels().some(ch => refreshDue(ch, settings.refreshIntervalMinutes, now))) return;
    try {
      const result = await this.refreshService.refreshAll(startup ? {} : {dueAt:now});
      if (result.newVideosTotal && this.store.getSettings().notifyNew && this.autoRefreshTimerId !== null) {
        const names = result.results.filter(r => r.newVideosCount).map(r => r.channelTitle);
        new Notice("OpenTube · " + result.newVideosTotal + " new " + (result.newVideosTotal === 1 ? "upload" : "uploads") +
          " from " + names.slice(0,3).join(", ") + (names.length > 3 ? " and " + (names.length - 3) + " more" : ""));
      }
    } catch { new Notice("OpenTube couldn't complete the scheduled check."); }
  }

  rescheduleAutoRefresh(): void {
    if (this.autoRefreshTimerId !== null) {
      window.clearInterval(this.autoRefreshTimerId);
      this.autoRefreshTimerId = null;
    }

    const settings = this.store.getSettings();
    if (!settings.autoRefreshEnabled) return;

    this.autoRefreshTimerId = window.setInterval(() => void this.checkForUploads(), 60000);
  }

  async ensureVideoBase(): Promise<string | undefined> {
    try {
      const result = await this.noteService.ensureBasesFile(this.store.getSettings());
      new Notice((result.created ? "Created base at " : "Kept existing base at ") + result.path);
      return result.path;
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  }

  async activateDashboardView(): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = null;
    const leaves = workspace.getLeavesOfType(OPENTUBE_VIEW_TYPE);

    if (leaves.length > 0) {
      leaf = leaves[0];
    } else {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: OPENTUBE_VIEW_TYPE, active: true });
    }

    if (leaf) {
      // Legacy workspaces may only support setActiveLeaf.
      if (typeof workspace.revealLeaf === "function") await workspace.revealLeaf(leaf);
      else workspace.setActiveLeaf(leaf, {focus:true});
    }
  }

  private discoverOpenMarksPluginApi(): OpenMarksPluginApi | undefined {
    const plugins = (this.app as unknown as {
      plugins?: { plugins?: Record<string, unknown> };
    }).plugins?.plugins;
    return openMarksAdapter(plugins?.["openmarks"]);
  }
}
