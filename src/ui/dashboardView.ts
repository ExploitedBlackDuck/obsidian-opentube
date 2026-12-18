import { openDuckBrowser } from "../services/playback";
import { clock, formatOf } from "../services/videoFormat";
import { buildWatchUrl, buildFallbackThumbnailUrl, validateThumbnailUrl } from "../security/urlValidator";
import { setup, shortcuts, privacy } from "./tools";
import { HealthModal } from "./health";
import { Modal, ItemView, Notice, Platform, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type OpenTubePlugin from "../main";
import {
  Channel,
  Collection,
  DateRangeFilter,
  LibraryCounts,
  SidebarSection,
  SortOrder,
  StatusFilter,
  StoreChangeEvent,
  VideoItem,
  WatchStatus,
} from "../types/models";
import { computeLibraryCounts, queryVideos } from "../services/queryService";
import { DashboardController } from "./dashboardController";
import {
  AddChannelModal,
  ChannelSettingsModal,
  CollectionModal,
  ImportExportModal,
  VideoDetailModal,
} from "./modals";
import { RefreshRuntimeState } from "../services/refreshService";

export const OPENTUBE_VIEW_TYPE = "opentube-dashboard-view";

const STATUS_LABELS: Record<WatchStatus, string> = {
  new: "New",
  unwatched: "Unwatched",
  watching: "Watching",
  watched: "Watched",
};

function historySummary(results: {historyAdded?:number; historyUnavailable?:boolean}[]): string {
  const added = results.reduce((sum,r) => sum + (r.historyAdded ?? 0), 0);
  const unavailable = results.filter(r => r.historyUnavailable).length;
  const checked = results.filter(r => r.historyAdded !== undefined).length;
  return (checked ? " History checked for " + checked + " channel(s), " + added + " added." : "") +
    (unavailable ? " Alternate feeds unavailable: " + unavailable + "." : "");
}

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const now = Date.now();
  const diffMs = now - ts;
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours >= 0 && diffHours < 1) return "Just now";
  if (diffHours >= 1 && diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays >= 1 && diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export class OpenTubeDashboardView extends ItemView {
  readonly controller: DashboardController;
  private unsubStore: (() => void) | null = null;
  private unsubRefresh: (() => void) | null = null;

  private rootEl!: HTMLElement;
  private selecting = false;
  private checked = new Set<string>();
  private bulkBar!: HTMLElement;
  private shortcuts!: HTMLElement;
  private sidebarEl!: HTMLElement;
  private saveWarning!: HTMLElement;
  private mainHeaderEl!: HTMLElement;
  private filterBarEl!: HTMLElement;
  private contentElArea!: HTMLElement;
  private footerEl!: HTMLElement;
  private searchInputEl: HTMLInputElement | null = null;

  private visibleVideos: VideoItem[] = [];
  private cardElements = new Map<string, HTMLElement>();
  private refreshState: RefreshRuntimeState;
  private keydownHandler: ((evt: KeyboardEvent) => void) | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: OpenTubePlugin,
  ) {
    super(leaf);
    const settings = this.plugin.store.getSettings();
    this.controller = new DashboardController({
      sidebarSection: "unwatched",
      viewMode: settings.defaultViewMode,
      sortOrder: settings.defaultSortOrder,
    });
    this.refreshState = this.plugin.refreshService.getRuntimeState();
  }

  getViewType(): string {
    return OPENTUBE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "OpenTube";
  }

  getIcon(): string {
    return "play-circle";
  }

  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("opentube-view-container");

    this.rootEl = container.createDiv({ cls: "opentube-dashboard" });
    this.rootEl.setAttr("tabindex", "0");

    this.sidebarEl = this.rootEl.createDiv({ cls: "opentube-sidebar" });
    const mainPane = this.rootEl.createDiv({ cls: "opentube-main" });
    this.saveWarning = mainPane.createDiv({ cls: "opentube-save-warning", attr: { role: "alert" } });
    this.renderSaveWarning();
    this.mainHeaderEl = mainPane.createDiv({ cls: "opentube-header" });
    this.shortcuts = mainPane.createDiv({ cls: "opentube-shortcuts" });
    this.filterBarEl = mainPane.createDiv({ cls: "opentube-filters" });
    this.bulkBar = mainPane.createDiv({ cls:"ot-bulk" });
    this.contentElArea = mainPane.createDiv({ cls: "opentube-content" });
    this.footerEl = mainPane.createDiv({ cls: "opentube-footer" });

    this.renderAll();

    this.unsubStore = this.plugin.store.subscribe((event) => {
      this.handleStoreChange(event);
    });

    this.unsubRefresh = this.plugin.refreshService.subscribe((state) => {
      this.refreshState = state;
      if (!this.visibleVideos.length) this.renderVideoList();
      this.renderSidebar();
      this.renderHeader();
      this.renderFooter();
    });

    this.keydownHandler = (evt: KeyboardEvent) => {
      this.handleKeyDown(evt);
    };
    this.rootEl.addEventListener("keydown", this.keydownHandler);
  }

  async onClose(): Promise<void> {
    this.unsubStore?.();
    this.unsubStore = null;
    this.unsubRefresh?.();
    this.unsubRefresh = null;
    if (this.keydownHandler && this.rootEl) {
      this.rootEl.removeEventListener("keydown", this.keydownHandler);
    }
    this.cardElements.clear();
  }

  private renderSaveWarning(): void {
    this.saveWarning.empty();
    this.saveWarning.hidden = !this.plugin.store.hasSaveError;
    if (this.saveWarning.hidden) return;
    this.saveWarning.createSpan({ text: "Changes are unsaved. Retry before closing Obsidian or export a JSON backup." });
    const retry = this.saveWarning.createEl("button", { text: "Retry save" });
    retry.addEventListener("click", () => {
      retry.disabled = true;
      void this.plugin.store.retrySave().catch(() => false).then(saved => {
        if (saved) return;
        new Notice("Still unable to save. Check vault permissions and free space.");
        retry.disabled = false;
      });
    });
  }

  private handleStoreChange(event: StoreChangeEvent): void {
    const { kinds, affectedVideoIds } = event;
    if (kinds.has("save-state")) this.renderSaveWarning();

    if (kinds.has("all") || kinds.has("settings")) {
      this.renderAll();
      return;
    }

    if (kinds.has("collections") || kinds.has("channels") || kinds.has("refresh-state")) {
      this.renderSidebar();
      this.renderHeader();
      this.renderFooter();
    }

    if (!this.visibleVideos.length && kinds.has("channels") && !kinds.has("videos")) {
      this.renderVideoList();
    }
    if (kinds.has("videos")) {
      this.renderSidebar();
      this.renderHeader();

      // Granular DOM patching when only 1-3 videos changed and membership didn't change
      if (affectedVideoIds && affectedVideoIds.length > 0 && affectedVideoIds.length <= 3) {
        const nextVideos = queryVideos(
          this.plugin.store.getData(),
          this.controller.toVideoQuery(),
        );
        const sameOrder =
          nextVideos.length === this.visibleVideos.length &&
          nextVideos.every((v, idx) => v.id === this.visibleVideos[idx]?.id);

        if (sameOrder && nextVideos.length > 0) {
          this.visibleVideos = nextVideos;
          for (const vidId of affectedVideoIds) {
            const video = this.plugin.store.getVideo(vidId);
            const existingEl = this.cardElements.get(vidId);
            if (video && existingEl) {
              const replacement = this.buildVideoItemElement(video);
              existingEl.replaceWith(replacement);
              this.cardElements.set(vidId, replacement);
            }
          }
          this.renderFooter();
          return;
        }
      }

      this.renderVideoList();
      this.renderFooter();
    }
  }

  private renderAll(): void {
    this.renderSidebar();
    this.renderHeader();
    this.renderFilterBar();
    this.renderVideoList();
    this.renderFooter();
  }

  // ---------- Sidebar ----------

  private isShortcutActive(status: string | null): boolean {
    const s = this.controller.state;
    return s.sidebarSection === "all" && !s.collectionId && !s.channelId &&
      !s.search && s.dateRange === "all" && s.status === status;
  }

  private renderSidebar(): void {
    const data = this.plugin.store.getData();
    const counts = computeLibraryCounts(data);
    this.sidebarEl.empty();
    this.shortcuts.empty();
    for (const [status, label, count] of [
      ["all", "All videos", counts.all], ["new", "New", counts.newTotal],
      ["watching", "Continue watching", counts.watching], ["watch_later", "Watch later", counts.watchLater],
    ] as const) {
      const active = this.isShortcutActive(status);
      const chip = this.shortcuts.createEl("button", {
        text: label, attr: { "data-status": status, "aria-pressed": String(active), title: "Show across the entire library" },
      });
      chip.createSpan({ text: String(count) });
      chip.onclick = () => { this.controller.openShortcut(status); this.renderAll(); };
    }

    const brand = this.sidebarEl.createDiv({ cls: "opentube-brand" });
    const brandTitle = brand.createDiv({ cls: "opentube-brand-title" });
    const iconSpan = brandTitle.createSpan({ cls: "opentube-brand-icon" });
    setIcon(iconSpan, "play-circle");
    brandTitle.createSpan({ text: "OpenTube" });

    const addBtn = brand.createEl("button", {
      cls: "opentube-icon-btn",
      attr: { "aria-label": "Add YouTube channel", title: "Add YouTube channel" },
    });
    setIcon(addBtn, "plus");
    addBtn.addEventListener("click", () => this.openAddChannelModal());

    // Smart queues
    const queueGroup = this.sidebarEl.createDiv({ cls: "opentube-nav-group" });
    queueGroup.createDiv({ cls: "opentube-nav-heading", text: "Library" });

    this.addNavItem(queueGroup, {
      icon: "inbox",
      label: "Unwatched Queue",
      count: counts.unwatchedQueue,
      newCount: counts.newTotal,
      active:
        this.controller.state.sidebarSection === "unwatched" &&
        !this.controller.state.channelId &&
        !this.controller.state.collectionId,
      onClick: () => {
        this.controller.selectSidebarSection("unwatched");
        this.renderAll();
      },
    });

    this.addNavItem(queueGroup, {
      icon: "clock",
      label: "Watch Later",
      count: counts.watchLater,
      active:
        this.controller.state.sidebarSection === "watch_later" &&
        !this.controller.state.channelId &&
        !this.controller.state.collectionId,
      onClick: () => {
        this.controller.selectSidebarSection("watch_later");
        this.renderAll();
      },
    });

    this.addNavItem(queueGroup, {
      icon: "check-circle",
      label: "Watched History",
      count: counts.watched,
      active:
        this.controller.state.sidebarSection === "watched" &&
        !this.controller.state.channelId &&
        !this.controller.state.collectionId,
      onClick: () => {
        this.controller.selectSidebarSection("watched");
        this.renderAll();
      },
    });

    this.addNavItem(queueGroup, {
      icon: "layers",
      label: "All Videos",
      count: counts.all,
      active:
        this.controller.state.sidebarSection === "all" &&
        !this.controller.state.channelId &&
        !this.controller.state.collectionId,
      onClick: () => {
        this.controller.selectSidebarSection("all");
        this.renderAll();
      },
    });

    if (data.savedSearches?.length) {
      const saved = this.sidebarEl.createDiv({cls:"opentube-nav-group"});
      saved.createDiv({cls:"opentube-nav-heading",text:"Saved searches"});
      for (const {name,query} of data.savedSearches) {
        const row = saved.createDiv({cls:"ot-saved"});
        row.createEl("button",{text:name,attr:{title:name}}).onclick = () => {
          if ((query.channelId && !data.channels[query.channelId]) ||
              (query.collectionId && !data.collections[query.collectionId])) {
            new Notice("This search refers to a missing channel or collection.");
            return;
          }
          Object.assign(this.controller.state, query, { visibleLimit:120, selectedVideoId:null });
          this.renderAll();
        };
        const remove = row.createEl("button",{attr:{"aria-label":"Remove search "+name,title:"Remove saved search"}});
        setIcon(remove,"x");
        remove.onclick = async () => {
          const dialog = new Modal(this.app);
          dialog.contentEl.createEl("p",{text:"Remove saved search “"+name+"”? Your videos will stay in the library."});
          dialog.contentEl.createEl("button",{text:"Remove search"}).onclick = async () => {
            await this.plugin.store.deleteSearch(name);
            dialog.close();
          };
          dialog.open();
        };
      }
    }

    const channels = this.plugin.store.listChannels();
    const favorites = channels.filter(ch => ch.favorite);
    if (favorites.length) {
      const group = this.sidebarEl.createDiv({cls:"opentube-nav-group"});
      group.createDiv({cls:"opentube-nav-heading", text:"Favorites"});
      for (const channel of favorites) this.renderChannelRow(group,channel,0,counts);
    }

    // Nested Collections & Channels
    const colGroup = this.sidebarEl.createDiv({ cls: "opentube-nav-group" });
    const colHeader = colGroup.createDiv({ cls: "opentube-nav-heading-row" });
    colHeader.createSpan({ cls: "opentube-nav-heading", text: "Collections & Channels" });
    const newColBtn = colHeader.createEl("button", {
      cls: "opentube-mini-btn",
      attr: { "aria-label": "New collection", title: "New collection" },
    });
    setIcon(newColBtn, "folder-plus");
    newColBtn.addEventListener("click", () => {
      new CollectionModal(this.app, this.plugin.store).open();
    });

    const collections = this.plugin.store.listCollections();

    const children = new Map<string | null, Collection[]>();
    const members = new Map<string | null, Channel[]>();
    for (const col of collections) {
      if (!children.has(col.parentId)) children.set(col.parentId, []);
      children.get(col.parentId)!.push(col);
    }
    for (const channel of channels) {
      if (!members.has(channel.collectionId)) members.set(channel.collectionId, []);
      members.get(channel.collectionId)!.push(channel);
    }
    const renderCollectionTree = (parentId: string | null, depth: number) => {
      const childCols = children.get(parentId) ?? [];
      for (const col of childCols) {
        this.renderCollectionRow(colGroup, col, depth, counts);
        if (!col.collapsed) {
          renderCollectionTree(col.id, depth + 1);
          const colChannels = members.get(col.id) ?? [];
          for (const ch of colChannels) {
            this.renderChannelRow(colGroup, ch, depth + 1, counts);
          }
        }
      }
    };

    renderCollectionTree(null, 0);

    // Uncategorized channels
    const rootChannels = channels.filter((ch) => ch.collectionId === null);
    if (rootChannels.length > 0) {
      if (collections.length > 0) {
        colGroup.createDiv({
          cls: "opentube-nav-subheading",
          text: "Uncategorized",
        });
      }
      for (const ch of rootChannels) {
        this.renderChannelRow(colGroup, ch, 0, counts);
      }
    }

    if (channels.length === 0) {
      const emptyHint = colGroup.createDiv({ cls: "opentube-sidebar-empty" });
      emptyHint.setText("No channels yet. Click + to subscribe via URL, ID, or @handle.");
    }
  }

  private addNavItem(
    parent: HTMLElement,
    opts: {
      icon: string;
      label: string;
      count: number;
      newCount?: number;
      active: boolean;
      onClick: () => void;
    },
  ): void {
    const row = parent.createDiv({
      cls: `opentube-nav-item${opts.active ? " is-active" : ""}`,
    });
    const left = row.createDiv({ cls: "opentube-nav-left" });
    const ic = left.createSpan({ cls: "opentube-nav-icon" });
    setIcon(ic, opts.icon);
    left.createEl("button",{cls:"opentube-nav-label ot-nav-button",text:opts.label,attr:{"aria-pressed":String(opts.active)}});

    const badges = row.createDiv({ cls: "opentube-nav-badges" });
    if (opts.newCount && opts.newCount > 0) {
      badges.createSpan({
        cls: "opentube-badge opentube-badge-new",
        text: `${opts.newCount} new`,
      });
    }
    badges.createSpan({ cls: "opentube-badge", text: String(opts.count) });

    row.addEventListener("click", () => { opts.onClick(); this.rootEl.focus(); });
  }

  private renderCollectionRow(
    parent: HTMLElement,
    col: Collection,
    depth: number,
    counts: LibraryCounts,
  ): void {
    const active = this.controller.state.collectionId === col.id;
    const row = parent.createDiv({
      cls: `opentube-nav-item opentube-collection-item${active ? " is-active" : ""}`,
    });
    row.addClass("ot-depth-" + Math.min(depth, 8));

    const left = row.createDiv({ cls: "opentube-nav-left" });
    const caretBtn = left.createEl("button",{cls:"opentube-caret ot-nav-button",
      attr:{"aria-expanded":String(!col.collapsed),"aria-label":(col.collapsed ? "Expand " : "Collapse ")+col.name}});
    setIcon(caretBtn, col.collapsed ? "chevron-right" : "chevron-down");
    caretBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.plugin.store.toggleCollectionCollapsed(col.id);
    });

    const folderIc = left.createSpan({ cls: "opentube-nav-icon" });
    setIcon(folderIc, "folder");
    left.createEl("button",{cls:"opentube-nav-label ot-nav-button",text:col.name,attr:{"aria-pressed":String(active)}});

    const right = row.createDiv({ cls: "opentube-nav-badges" });
    const newCnt = counts.newByCollection[col.id] ?? 0;
    const unwatchedCnt = counts.unwatchedByCollection[col.id] ?? 0;
    if (newCnt > 0) {
      right.createSpan({
        cls: "opentube-badge opentube-badge-new",
        text: String(newCnt),
        attr: { title: `${newCnt} new videos` },
      });
    } else if (unwatchedCnt > 0) {
      right.createSpan({ cls: "opentube-badge", text: String(unwatchedCnt) });
    }

    const editBtn = right.createEl("button", {
      cls: "opentube-row-action",
      attr: { "aria-label": "Edit collection", title: "Edit collection" },
    });
    setIcon(editBtn, "pencil");
    editBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      new CollectionModal(this.app, this.plugin.store, col).open();
    });

    row.addEventListener("click", () => {
      this.controller.selectCollection(col.id);
      this.renderAll();
      this.rootEl.focus();
    });
  }

  private renderChannelRow(
    parent: HTMLElement,
    channel: Channel,
    depth: number,
    counts: LibraryCounts,
  ): void {
    const active = this.controller.state.channelId === channel.id;
    const isRefreshing = this.refreshState.activeChannelIds.has(channel.id);

    const row = parent.createDiv({
      cls: `opentube-nav-item opentube-channel-item${active ? " is-active" : ""}${channel.lastError ? " has-error" : ""}`,
    });
    row.addClass("ot-depth-" + Math.min(depth, 8));

    const left = row.createDiv({ cls: "opentube-nav-left" });
    const ic = left.createSpan({
      cls: `opentube-nav-icon${isRefreshing ? " is-spinning" : ""}`,
    });
    setIcon(ic, channel.lastError ? "alert-triangle" : isRefreshing ? "refresh-cw" : "tv");
    if (channel.lastError) {
      ic.setAttr("title", `Last refresh failed: ${channel.lastError}`);
    }

    const labelEl = left.createEl("button",{
      cls: "opentube-nav-label ot-nav-button", attr:{"aria-pressed":String(active)},
      text: channel.title,
    });
    labelEl.setAttr("title", channel.title);

    const right = row.createDiv({ cls: "opentube-nav-badges" });
    const newCnt = counts.newByChannel[channel.id] ?? 0;
    const unwatchedCnt = counts.unwatchedByChannel[channel.id] ?? 0;
    const total = counts.totalByChannel[channel.id] ?? 0;
    right.createSpan({
      cls: "opentube-badge" + (newCnt ? " opentube-badge-new" : ""),
      text: String(total),
      attr: {title: total + " saved · " + newCnt + " new · " + unwatchedCnt + " unwatched",
        "aria-label": total + " saved videos, " + newCnt + " new"},
    });

    const refreshBtn = right.createEl("button", {
      cls: "opentube-row-action",
      attr: { "aria-label": "Refresh channel", title: "Refresh channel" },
    });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.refreshSingleChannel(channel.id);
    });

    const cfgBtn = right.createEl("button", {
      cls: "opentube-row-action",
      attr: { "aria-label": "Channel settings", title: "Channel settings" },
    });
    setIcon(cfgBtn, "sliders-horizontal");
    cfgBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.editChannel(channel);
    });

    row.addEventListener("click", () => {
      this.controller.selectChannel(channel.id);
      this.renderAll();
      this.rootEl.focus();
    });
  }

  // ---------- Header & Filter Bar ----------

  private renderHeader(): void {
    this.mainHeaderEl.empty();
    const state = this.controller.state;
    const data = this.plugin.store.getData();

    let heading = "Unwatched Queue";
    let subtext = "";

    if (state.channelId && data.channels[state.channelId]) {
      const ch = data.channels[state.channelId];
      heading = ch.title;
      subtext = ch.lastError
        ? `Cached fallback • Last error: ${ch.lastError}`
        : ch.lastSuccessfulRefreshAt
          ? `Last updated ${formatShortDate(ch.lastSuccessfulRefreshAt)}`
          : "Not refreshed yet";
    } else if (state.collectionId && data.collections[state.collectionId]) {
      heading = this.plugin.store.getCollectionPath(state.collectionId);
      subtext = "Includes nested sub-collections";
    } else {
      const sectionNames: Record<SidebarSection, string> = {
        unwatched: "Unwatched Queue",
        watch_later: "Watch Later",
        watched: "Watched History",
        all: "All Discovered Videos",
      };
      heading = sectionNames[state.sidebarSection];
      subtext = data.lastGlobalRefreshAt
        ? `Last library check ${formatShortDate(data.lastGlobalRefreshAt)}`
        : "Public Atom feeds • Local viewing status";
    }

    const nav = this.mainHeaderEl.createEl("button", {
      cls: "opentube-icon-btn", attr: { title: "Toggle library", "aria-label": "Toggle library" },
    });
    setIcon(nav, "panel-left");
    nav.onclick = () => this.rootEl.classList.toggle("ot-toggle");
    const titleWrap = this.mainHeaderEl.createDiv({ cls: "opentube-header-title-wrap" });
    titleWrap.createEl("h2", { cls: "opentube-header-title", text: heading });
    titleWrap.createDiv({ cls: "opentube-header-sub", text: subtext });

    const actions = this.mainHeaderEl.createDiv({ cls: "opentube-header-actions" });

    const current = state.channelId ? data.channels[state.channelId] : undefined;
    if (current) {
      const title = current.favorite ? "Remove from favorites" : "Add to favorites";
      const star = actions.createEl("button",{cls:"opentube-btn ot-star",
        attr:{title,"aria-label":title,"aria-pressed":String(!!current.favorite)}});
      setIcon(star,"star");
      star.onclick = () => void this.plugin.store.updateChannel(current.id,{favorite:!current.favorite});
    }

    // Clear "New" badge action (transitions new -> unwatched, never marks watched)
    const clearNewBtn = actions.createEl("button", {
      cls: "opentube-btn",
      text: "Clear New in results",
      attr: { title: "Mark all matching New videos as Unwatched, including results below Load more" },
    });
    clearNewBtn.addEventListener("click", () => {
      const ids = new Set(this.visibleVideos.map(video => video.id));
      void this.plugin.store.markNewAsUnwatched(ids).then(changed => {
        new Notice(
          changed > 0
            ? `Moved ${changed} video${changed === 1 ? "" : "s"} from New to Unwatched.`
            : "No New videos to clear.",
        );
      }).catch((error: unknown) => { new Notice(String(error)); });
    });

    const addBtn = actions.createEl("button", {
      cls: "opentube-btn",
      text: "+ Channel",
    });
    addBtn.addEventListener("click", () => this.openAddChannelModal());

    if (state.channelId) {
      const current = data.channels[state.channelId];
      if (current) actions.createEl("button", {cls:"opentube-btn", text:"Edit channel"})
        .addEventListener("click", () => this.editChannel(current));
    }
    const progress = this.refreshState.progress;
    const refreshBtn = actions.createEl("button", {
      cls: `opentube-btn mod-cta${this.refreshState.isGlobalRefreshing ? " is-busy" : ""}`,
      text: this.refreshState.isGlobalRefreshing
        ? (progress ? `Checking ${progress.completed}/${progress.total}` : "Refreshing…")
        : state.channelId
          ? "Refresh Channel"
          : "Refresh All",
    });
    refreshBtn.disabled = this.refreshState.isGlobalRefreshing;
    refreshBtn.addEventListener("click", () => {
      if (state.channelId) {
        void this.refreshSingleChannel(state.channelId);
      } else {
        void this.refreshAllChannels();
      }
    });

    if (!state.channelId && !progress) {
      const failed = Object.values(data.channels).filter(ch => ch.lastError && !ch.paused);
      if (failed.length) {
        const retry = actions.createEl("button", {
          cls: "opentube-btn",
          text: `Retry failed (${failed.length})`,
          attr: { title: failed.slice(0, 8).map(ch => ch.title).join(", ") },
        });
        retry.addEventListener("click", () => void this.refreshAllChannels(true));
      }
    }

    const healthBtn = actions.createEl("button", {
      cls: "opentube-btn", attr: { title: "Channel health", "aria-label": "Channel health" },
    });
    setIcon(healthBtn, "activity");
    healthBtn.onclick = () => new HealthModal(this.app, this.plugin).open();

    const ioBtn = actions.createEl("button", {
      cls: "opentube-btn",
      attr: { "aria-label": "Import / Export", title: "Import / Export (JSON, OPML, CSV)" },
    });
    setIcon(ioBtn, "arrow-up-down");
    ioBtn.addEventListener("click", () => {
      new ImportExportModal(this.app, this.plugin.store).open();
    });

    const baseBtn = actions.createEl("button", {
      cls: "opentube-btn",
      attr: { "aria-label": "Open Obsidian Base", title: "Create / Open OpenTube Videos.base" },
    });
    setIcon(baseBtn, "table");
    baseBtn.addEventListener("click", () => {
      void (async () => {
        const path = await this.plugin.ensureVideoBase();
        if (!path) return;
        const file = this.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(file);
      })().catch(() => { new Notice("OpenTube couldn’t complete this action."); });
    });
  }

  private renderFilterBar(): void {
    this.filterBarEl.empty();
    const state = this.controller.state;

    const formats = this.filterBarEl.createDiv({cls:"ot-formats",
      attr:{"aria-label":"Video format",role:"group"}});
    for (const [value,label] of [["all","All formats"],["video","Videos"],["short","Shorts"],["live","Live"]] as const) {
      const button = formats.createEl("button",{text:label,attr:{"aria-pressed":String(state.format === value)}});
      button.addEventListener("click", () => {
        state.format = value;
        state.visibleLimit = 120;
        for (const b of Array.from(formats.querySelectorAll("button"))) b.setAttribute("aria-pressed", String(b === button));
        this.renderVideoList();
        this.renderFooter();
      });
    }
    formats.createSpan({text:"Formats are estimated. Correct them in Video details.",cls:"ot-format-hint"});
    // Search box
    const searchWrap = this.filterBarEl.createDiv({ cls: "opentube-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "opentube-search-icon" });
    setIcon(searchIcon, "search");
    this.searchInputEl = searchWrap.createEl("input", {
      type: "search",
      cls: "opentube-search-input",
      value: state.search,
      attr: {
        placeholder: "Search titles, channels, descriptions… (/)",
        "aria-label": "Search videos",
      },
    });
    const syncSearch = () => {
      this.controller.state.search = this.searchInputEl?.value ?? "";
      this.renderVideoList();
      this.renderFooter();
    };
    this.searchInputEl.addEventListener("input", syncSearch);
    this.searchInputEl.addEventListener("change", syncSearch);
    this.searchInputEl.addEventListener("search", syncSearch);

    const save = this.filterBarEl.createEl("button",{cls:"opentube-icon-btn",attr:{title:"Save search","aria-label":"Save search"}});
    setIcon(save,"bookmark-plus");
    save.onclick = () => {
      const query = this.controller.toVideoQuery();
      const modal = new Modal(this.app);
      const form = modal.contentEl.createEl("form");
      form.createEl("h3",{text:"Save current search"});
      const input = form.createEl("input",{attr:{placeholder:"Search name","aria-label":"Search name",maxlength:"80"}});
      input.required = true;
      form.createEl("button",{text:"Save",type:"submit",cls:"mod-cta"});
      form.onsubmit = async event => {
        event.preventDefault();
        if (await this.plugin.store.saveSearch(input.value,query)) modal.close();
        else new Notice("Choose a unique, nonempty search name.");
      };
      modal.open();
      input.focus();
    };

    const select = this.filterBarEl.createEl("button",{text:this.selecting ? "Done" : "Select"});
    select.onclick = () => {
      this.selecting = !this.selecting;
      this.checked.clear();
      this.renderFilterBar();
      this.renderVideoList();
    };

    // Status filter
    const statusSelect = this.filterBarEl.createEl("select", {
      cls: "opentube-select",
      attr: { "aria-label": "Filter by status" },
    });
    const statusOptions: Array<[StatusFilter, string]> = [
      ["all", "All Statuses"],
      ["unwatched_queue", "Unwatched Queue"],
      ["new", "New"],
      ["unwatched", "Unwatched"],
      ["watching", "Watching"],
      ["watched", "Watched"],
      ["watch_later", "Watch Later"],
    ];
    for (const [val, label] of statusOptions) {
      const opt = statusSelect.createEl("option", { value: val, text: label });
      if (val === state.status) opt.selected = true;
    }
    statusSelect.addEventListener("change", () => {
      this.controller.state.status = statusSelect.value as StatusFilter;
      this.renderVideoList();
      this.renderFooter();
    });

    // Date range filter
    const dateSelect = this.filterBarEl.createEl("select", {
      cls: "opentube-select",
      attr: { "aria-label": "Filter by publication date" },
    });
    const dateOptions: Array<[DateRangeFilter, string]> = [
      ["all", "Any Date"],
      ["today", "Today"],
      ["7d", "Last 7 Days"],
      ["30d", "Last 30 Days"],
      ["90d", "Last 90 Days"],
      ["year", "Last Year"],
    ];
    for (const [val, label] of dateOptions) {
      const opt = dateSelect.createEl("option", { value: val, text: label });
      if (val === state.dateRange) opt.selected = true;
    }
    dateSelect.addEventListener("change", () => {
      this.controller.state.dateRange = dateSelect.value as DateRangeFilter;
      this.renderVideoList();
      this.renderFooter();
    });

    // Sort selector
    const sortSelect = this.filterBarEl.createEl("select", {
      cls: "opentube-select",
      attr: { "aria-label": "Sort videos" },
    });
    const sortOptions: Array<[SortOrder, string]> = [
      ["newest", "Newest First"],
      ["oldest", "Oldest First"],
      ["channel", "Channel A–Z"],
      ["title", "Title A–Z"],
    ];
    for (const [val, label] of sortOptions) {
      const opt = sortSelect.createEl("option", { value: val, text: label });
      if (val === state.sortOrder) opt.selected = true;
    }
    sortSelect.addEventListener("change", () => {
      this.controller.state.sortOrder = sortSelect.value as SortOrder;
      this.renderVideoList();
    });

    // View mode toggle (Grid vs Compact List)
    const modeToggle = this.filterBarEl.createDiv({ cls: "opentube-mode-toggle" });
    const gridBtn = modeToggle.createEl("button", {
      cls: `opentube-icon-btn${state.viewMode === "grid" ? " is-active" : ""}`,
      attr: { "aria-label": "Thumbnail Grid view", title: "Thumbnail Grid (v)" },
    });
    setIcon(gridBtn, "layout-grid");
    gridBtn.addEventListener("click", () => {
      if (this.controller.state.viewMode !== "grid") {
        this.controller.state.viewMode = "grid";
        this.renderFilterBar();
        this.renderVideoList();
      }
    });

    const listBtn = modeToggle.createEl("button", {
      cls: `opentube-icon-btn${state.viewMode === "list" ? " is-active" : ""}`,
      attr: { "aria-label": "Compact List view", title: "Compact List (v)" },
    });
    setIcon(listBtn, "list");
    listBtn.addEventListener("click", () => {
      if (this.controller.state.viewMode !== "list") {
        this.controller.state.viewMode = "list";
        this.renderFilterBar();
        this.renderVideoList();
      }
    });
  }

  // ---------- Video Grid / Compact List ----------

  private renderBulk(): void {
    this.bulkBar.empty();
    if (!this.selecting) return;
    const loaded = this.visibleVideos.slice(0,this.controller.state.visibleLimit);
    this.bulkBar.createSpan({text:this.checked.size+" selected",attr:{"aria-live":"polite"}});
    const choose = (videos: VideoItem[]) => {
      this.checked = new Set(videos.map(v => v.id));
      this.renderVideoList();
    };
    this.bulkBar.createEl("button",{text:"Loaded ("+loaded.length+")"}).onclick = () => choose(loaded);
    if (loaded.length < this.visibleVideos.length) {
      this.bulkBar.createEl("button",{text:"All matches ("+this.visibleVideos.length+")"}).onclick = () => choose(this.visibleVideos);
    }
    this.bulkBar.createEl("button",{text:"Clear"}).onclick = () => choose([]);
    const picker = this.bulkBar.createEl("select",{attr:{"aria-label":"Bulk action"}});
    for (const [value,text] of [["","Choose action"],["watched","Mark watched"],["unwatched","Mark unwatched"],
      ["watching","Mark watching"],["later","Add to Watch later"],["remove_later","Remove from Watch later"]]) {
      picker.createEl("option",{value,text});
    }
    const apply = this.bulkBar.createEl("button",{text:"Apply",cls:"mod-cta"});
    apply.disabled = true;
    picker.onchange = () => { apply.disabled = !picker.value || !this.checked.size; };
    apply.onclick = async () => {
      const ids = new Set(this.checked);
      apply.disabled = true;
      try {
        const count = await this.plugin.store.bulkUpdate(ids, picker.value as WatchStatus | "later" | "remove_later");
      this.checked.clear();
      this.renderVideoList();
      new Notice(this.plugin.store.hasSaveError ? "Changes are in memory only. Retry save." : "Updated "+count+" videos.");
      } catch (e) { apply.disabled = false; new Notice(String(e)); }
    };
  }

  private renderVideoList(): void {
    this.contentElArea.empty();
    this.cardElements.clear();

    const data = this.plugin.store.getData();
    this.visibleVideos = queryVideos(data, this.controller.toVideoQuery());
    if (this.shortcuts) {
      this.shortcuts.querySelectorAll("button[data-status]").forEach(btn =>
        btn.setAttribute("aria-pressed", String(this.isShortcutActive(btn.getAttribute("data-status")))));
    }
    this.controller.ensureValidSelection(this.visibleVideos);
    if (this.selecting) {
      const matches = new Set(this.visibleVideos.map(v => v.id));
      for (const id of this.checked) if (!matches.has(id)) this.checked.delete(id);
    }
    if (this.bulkBar) this.renderBulk();

    if (this.visibleVideos.length === 0) {
      const empty = this.contentElArea.createDiv({ cls: "opentube-empty-state" });
      const state = this.controller.emptyState(
        Object.keys(data.channels).length > 0,
        Object.keys(data.videos).length > 0,
        this.refreshState.isGlobalRefreshing || this.refreshState.activeChannelIds.size > 0,
      );
      const messages = {
        welcome: ["Follow your first channel", "Use a YouTube @handle, channel URL or ID. You can also import CSV or OPML subscriptions or an OpenTube JSON backup."],
        refreshing: ["Checking for uploads…", "Videos will appear here as channels respond."],
        fetch: ["No uploads saved yet", "Refresh your subscriptions to check YouTube for recent videos."],
        filtered: ["No matching videos", "Try All formats or clear the other filters. Format estimates depend on the available video metadata."],
        scope: ["No videos in this selection", "Choose another channel or collection, or browse all videos."],
        unwatched: ["You’re caught up", "There’s nothing left in your unwatched queue."],
        watch_later: ["Watch Later is empty", "Select a video and press L to save it here."],
        watched: ["No watched videos yet", "Select a video and press W to mark it as watched."],
        all: ["No videos to display", "Check your channel selection."],
      };
      const [heading, description] = messages[state];
      empty.createEl("h3", { text: heading });
      empty.createEl("p", { text: description });
      if (state === "welcome") {
        const guide = empty.createDiv({cls:"ot-first-use"});
        const prefs = data.settings;
        guide.createEl("p",{text: "Adding or refreshing a channel contacts YouTube. No Google sign-in is needed."});
        guide.createEl("p",{text: (prefs.autoRefreshEnabled ? "Scheduled checks on" : "Manual checks only") +
          " · " + (prefs.loadRemoteThumbnails ? "Remote thumbnails on" : "Local placeholders")});
        guide.createEl("p",{text:"After adding a channel, select a video. Press L to save it for later or N to create a note. Opening a video leaves its status unchanged."});
      }
      const actions = empty.createDiv({ cls: "opentube-empty-actions" });
      const button = (text: string, action: () => void) => {
        const btn = actions.createEl("button", { text });
        btn.addEventListener("click", action);
        return btn;
      };
      if (state === "welcome") {
        button("Guided setup", () => setup(this.plugin));
        button("Add channel", () => this.openAddChannelModal()).addClass("mod-cta");
        button("Import library", () => new ImportExportModal(this.app, this.plugin.store).open());
      } else if (state === "fetch") {
        button("Refresh all", () => void this.refreshAllChannels());
      } else if (state !== "refreshing") {
        button(state === "filtered" ? "Clear filters" : "Show all videos", () => {
          this.controller.clearFilters();
          if (state !== "filtered") this.controller.selectSidebarSection("all");
          this.renderAll();
        });
      }
      return;
    }

    const viewMode = this.controller.state.viewMode;
    const container = this.contentElArea.createDiv({
      cls: viewMode === "grid" ? "opentube-grid" : "opentube-list",
    });

    const limit = this.controller.state.visibleLimit;
    const slice = this.visibleVideos.slice(0, limit);

    for (const video of slice) {
      const el = this.buildVideoItemElement(video);
      container.appendChild(el);
      this.cardElements.set(video.id, el);
    }

    if (this.visibleVideos.length > limit) {
      const moreWrap = this.contentElArea.createDiv({ cls: "opentube-load-more" });
      const btn = moreWrap.createEl("button", {
        cls: "opentube-btn",
        text: `Show more (${this.visibleVideos.length - limit} remaining)`,
      });
      btn.addEventListener("click", () => {
        this.controller.state.visibleLimit += 120;
        this.renderVideoList();
        this.renderFooter();
      });
    }
  }

  private buildVideoItemElement(video: VideoItem): HTMLElement {
    const isGrid = this.controller.state.viewMode === "grid";
    const isSelected = this.controller.state.selectedVideoId === video.id;
    const settings = this.plugin.store.getSettings();

    const item = this.contentElArea.ownerDocument.createDocumentFragment().createEl("article");
    item.className = `opentube-video ${isGrid ? "is-grid" : "is-list"} status-${video.watchStatus}${isSelected ? " is-selected" : ""}`;
    item.dataset.videoId = video.id;

    item.addEventListener("click", () => {
      this.setSelectedVideo(video.id);
    });

    // Thumbnail (grid & compact thumbnail in list)
    const thumbWrap = item.createDiv({ cls: "opentube-thumb-wrap" });
    thumbWrap.setAttr("title", "Play using your default player");
    thumbWrap.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.setSelectedVideo(video.id);
      this.playDefault(video);
    });

    if (settings.loadRemoteThumbnails) {
      const img = thumbWrap.createEl("img", {
        cls: "opentube-thumb",
        attr: {
          src: validateThumbnailUrl(video.thumbnailUrl, video.id) ?? buildFallbackThumbnailUrl(video.id),
          alt: video.title,
          loading: "lazy",
          referrerpolicy: "no-referrer",
        },
      });
      img.addEventListener("load", () => this.plugin.store.activity.record("image"));
      img.addEventListener("error", () => {
        img.remove();
        this.renderThumbPlaceholder(thumbWrap, video);
      });
    } else {
      this.renderThumbPlaceholder(thumbWrap, video);
    }

    // Status pill overlay
    thumbWrap.createSpan({
      cls: `opentube-status-pill pill-${video.watchStatus}`,
      text: STATUS_LABELS[video.watchStatus],
    });

    if (video.watchLater) {
      thumbWrap.createSpan({
        cls: "opentube-wl-pill",
        text: "Watch Later",
      });
    }

    if (video.durationSeconds) thumbWrap.createSpan({cls:"ot-time",text:clock(video.durationSeconds)});

    // Metadata body
    const body = item.createDiv({ cls: "opentube-video-body" });

    const titleLink = body.createEl("a", {
      cls: "opentube-video-title",
      text: video.title,
      attr: {
        href: buildWatchUrl(video.id),
        rel: "noreferrer noopener",
        title: "Open with your default player",
      },
    });
    titleLink.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      this.setSelectedVideo(video.id);
      this.playDefault(video);
    });

    const metaRow = body.createDiv({ cls: "opentube-video-meta" });
    const chBtn = metaRow.createEl("button", {
      cls: "opentube-channel-link",
      text: video.channelTitle,
      attr: { title: `Filter by ${video.channelTitle}` },
    });
    chBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.controller.selectChannel(video.channelId);
      this.renderAll();
    });

    metaRow.createSpan({ cls: "opentube-dot", text: "•" });
    metaRow.createSpan({
      cls: "opentube-date",
      text: formatShortDate(video.publishedAt),
      attr: { title: new Date(video.publishedAt).toLocaleString() },
    });

    const kind = formatOf(video);
    if (kind !== "video") metaRow.createSpan({cls:"opentube-archived-tag", text:kind === "live" ? "Live" : "Short"});
    if (video.durationSeconds && this.controller.state.viewMode === "list")
      metaRow.createSpan({cls:"ot-time-inline",text:clock(video.durationSeconds)});
    if (!video.inLatestFeed) {
      metaRow.createSpan({
        cls: "opentube-archived-tag",
        text: "Archived",
        attr: {
          title:
            "Saved locally outside the latest channel feed.",
        },
      });
    }

    // Quick actions
    const actions = body.createDiv({ cls: "opentube-video-actions" });

    if (this.selecting) {
      const box = actions.createEl("input",{type:"checkbox",attr:{"aria-label":"Select "+video.title}});
      box.checked = this.checked.has(video.id);
      item.classList.toggle("ot-checked", box.checked);
      box.onclick = event => event.stopPropagation();
      box.onchange = () => {
        item.classList.toggle("ot-checked", box.checked);
        if (box.checked) this.checked.add(video.id);
        else this.checked.delete(video.id);
        this.renderBulk();
      };
    }
    const statusSelect = actions.createEl("select", {
      cls: "opentube-status-select",
      attr: { "aria-label": "Viewing status" },
    });
    for (const status of ["new", "unwatched", "watching", "watched"] as WatchStatus[]) {
      const opt = statusSelect.createEl("option", {
        value: status,
        text: STATUS_LABELS[status],
      });
      if (status === video.watchStatus) opt.selected = true;
    }
    statusSelect.addEventListener("click", (evt) => evt.stopPropagation());
    statusSelect.addEventListener("change", (evt) => {
      evt.stopPropagation();
      void this.plugin.store.setVideoStatus(video.id, statusSelect.value as WatchStatus);
    });

    const play = actions.createEl("button", {cls:"opentube-mini-btn",
      attr:{"aria-label":"Play with…",title:"Play with…"}});
    setIcon(play, "play");
    play.addEventListener("click", evt => {
      evt.stopPropagation();
      this.choosePlayer(video);
    });

    const watchedBtn = actions.createEl("button", {
      cls: `opentube-mini-btn${video.watchStatus === "watched" ? " is-active" : ""}`,
      attr: {
        "aria-label": video.watchStatus === "watched" ? "Mark Unwatched" : "Mark Watched",
        title: video.watchStatus === "watched" ? "Mark Unwatched (w)" : "Mark Watched (w)",
      },
    });
    setIcon(watchedBtn, "check");
    watchedBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      const next: WatchStatus =
        video.watchStatus === "watched" ? "unwatched" : "watched";
      void this.plugin.store.setVideoStatus(video.id, next);
    });

    const wlBtn = actions.createEl("button", {
      cls: `opentube-mini-btn${video.watchLater ? " is-active" : ""}`,
      attr: {
        "aria-label": video.watchLater ? "Remove from Watch Later" : "Add to Watch Later",
        title: "Toggle Watch Later (l)",
      },
    });
    setIcon(wlBtn, "clock");
    wlBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.plugin.store.toggleWatchLater(video.id);
    });

    const noteBtn = actions.createEl("button", {
      cls: `opentube-mini-btn${video.notePath ? " is-active" : ""}`,
      attr: {
        "aria-label": video.notePath ? "Open / Sync Obsidian note" : "Create Obsidian note",
        title: video.notePath ? "Open / Sync Note (n)" : "Create Note (n)",
      },
    });
    setIcon(noteBtn, "file-text");
    noteBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.openNoteSafely(video);
    });

    if (settings.openMarksEnabled) {
      const omBtn = actions.createEl("button", {
        cls: `opentube-mini-btn${video.savedToOpenMarks ? " is-active" : ""}`,
        attr: {
          "aria-label": video.savedToOpenMarks ? "Find or restore bookmark" : "Save link to OpenMarks",
          title: video.savedToOpenMarks ? "Find or restore bookmark (b)" : "Save to OpenMarks (b)",
        },
      });
      setIcon(omBtn, "bookmark");
      omBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        void this.saveToOpenMarks(video);
      });
    }

    const detailBtn = actions.createEl("button", {
      cls: "opentube-mini-btn",
      attr: { "aria-label": "Video details", title: "Details & description" },
    });
    setIcon(detailBtn, "info");
    detailBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      new VideoDetailModal(this.app, video, {
        onMetadata: (format, seconds) => this.plugin.store.setVideoMetadata(video.id,format,seconds),
        onChoosePlayer: (v) => this.choosePlayer(v),
        onStatusChange: async (v, s) => {
          await this.plugin.store.setVideoStatus(v.id, s);
        },
        onToggleWatchLater: async (v) => {
          await this.plugin.store.toggleWatchLater(v.id);
        },
        onCreateOrOpenNote: (v, notes) => this.createOrOpenVideoNote(v, notes),
        onSaveToOpenMarks: (v) => this.saveToOpenMarks(v),
      }).open();
    });

    return item;
  }

  private renderThumbPlaceholder(parent: HTMLElement, video: VideoItem): void {
    const placeholder = parent.createDiv({ cls: "opentube-thumb-placeholder" });
    const icon = placeholder.createSpan({ cls: "opentube-thumb-placeholder-icon" });
    setIcon(icon, "play");
    placeholder.createSpan({
      cls: "opentube-thumb-placeholder-label",
      text: video.channelTitle,
    });
  }

  // ---------- Footer ----------

  private renderFooter(): void {
    this.footerEl.empty();
    const showing = Math.min(this.visibleVideos.length, this.controller.state.visibleLimit);
    this.footerEl.createSpan({
      text: `Showing ${showing} of ${this.visibleVideos.length} videos`,
    });
    this.footerEl.createEl("button",{text:"Privacy and activity"}).onclick = () => privacy(this.plugin);
    this.footerEl.createEl("button",{text:"Shortcuts (?)"}).onclick = () => shortcuts(this.plugin);
  }

  // ---------- Selection & Keyboard ----------

  private setSelectedVideo(videoId: string): void {
    const prevId = this.controller.state.selectedVideoId;
    if (prevId === videoId) return;
    if (prevId) {
      this.cardElements.get(prevId)?.removeClass("is-selected");
    }
    this.controller.state.selectedVideoId = videoId;
    const nextEl = this.cardElements.get(videoId);
    if (nextEl) {
      nextEl.addClass("is-selected");
      nextEl.scrollIntoView({ block: "nearest" });
    }
  }

  private handleKeyDown(evt: KeyboardEvent): void {
    const target = evt.target as HTMLElement | null;
    if (target?.closest("button, a[href]") && (evt.key === "Enter" || evt.key === " ")) return;
    if (evt.key === "Escape" && target !== this.searchInputEl) return;
    const isInputFocused = Boolean(
      target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable),
    );

    if (evt.key === "?" && !isInputFocused && !evt.metaKey && !evt.altKey && !evt.ctrlKey) {
      evt.preventDefault();
      shortcuts(this.plugin);
      return;
    }
    const handled = this.controller.handleKeyDown(
      evt.key,
      {
        ctrlKey: evt.ctrlKey,
        metaKey: evt.metaKey,
        altKey: evt.altKey,
        isInputFocused,
      },
      this.visibleVideos,
      {
        onOpenSelected: (v) => this.playDefault(v),
        onSetStatus: (v, s) => void this.plugin.store.setVideoStatus(v.id, s),
        onToggleWatchLater: (v) => void this.plugin.store.toggleWatchLater(v.id),
        onCreateOrOpenNote: (v) => void this.openNoteSafely(v),
        onSaveToOpenMarks: (v) => void this.saveToOpenMarks(v),
        onToggleViewMode: () => {
          this.renderFilterBar();
          this.renderVideoList();
        },
        onFocusSearch: () => {
          this.searchInputEl?.focus();
          this.searchInputEl?.select();
        },
        onRefresh: () => void this.refreshAllChannels(),
        onSelectionChanged: (v) => {
          if (v) {
            for (const [id, el] of this.cardElements.entries()) {
              el.toggleClass("is-selected", id === v.id);
            }
            this.cardElements.get(v.id)?.scrollIntoView({ block: "nearest" });
          }
        },
      },
    );

    if (handled) {
      evt.preventDefault();
      if (isInputFocused && evt.key === "Escape" && this.searchInputEl) {
        this.searchInputEl.value = "";
        this.searchInputEl.blur();
        this.renderVideoList();
        this.renderFooter();
      }
    }
  }

  // ---------- Actions ----------

  private openAddChannelModal(): void {
    new AddChannelModal(
      this.app,
      this.plugin.store,
      this.plugin.channelResolver,
      this.plugin.refreshService,
    ).open();
  }

  private editChannel(channel: Channel): void {
    new ChannelSettingsModal(this.app, this.plugin.store, this.plugin.refreshService, channel,
      this.plugin.channelResolver, id => { this.controller.selectChannel(id); this.renderAll(); }).open();
  }

  private choosePlayer(video: VideoItem): void {
    const modal = new Modal(this.app);
    modal.titleEl.setText("Play with…");
    modal.contentEl.createEl("p", { text: video.title });
    const option = (label: string, description: string, action: () => void | Promise<void>) => {
      const row = modal.contentEl.createDiv({ cls: "opentube-player-choice" });
      row.createEl("button", { text: label }).onclick = () => {
        modal.close();
        void action();
      };
      row.createSpan({ text: description });
    };
    option("Default browser", "For Premium, sign in to YouTube in your browser.", () => void this.openVideoOnYouTube(video));
    if (Platform.isMacOS) {
      option("DuckDuckGo for Mac", "Enable Duck Player in DuckDuckGo to limit tracking. YouTube can still log views.", () => void this.openDuck(video));
    }
    option("In Obsidian", "Loads a YouTube privacy-enhanced embed. Google receives requests and ads may appear.", () => this.playEmbedded(video));
    option("Copy link", "Copy the public video URL without opening YouTube.", async () => {
      try {
        await navigator.clipboard.writeText(buildWatchUrl(video.id));
        new Notice("Video link copied.");
      } catch {
        new Notice("Couldn’t copy the link. You can select the URL in video details.");
      }
    });
    modal.contentEl.createEl("button", { text: "Cancel" }).onclick = () => modal.close();
    modal.open();
  }

  private playDefault(video: VideoItem): void {
    const destination = this.plugin.store.getSettings().playback;
    if (destination === "ask") this.choosePlayer(video);
    else if (destination === "duckduckgo") void this.openDuck(video);
    else if (destination === "embedded") this.playEmbedded(video);
    else void this.openVideoOnYouTube(video);
  }

  private async openDuck(video: VideoItem): Promise<void> {
    if (!Platform.isMacOS) {
      new Notice("DuckDuckGo routing requires macOS. Choose a different player in OpenTube settings.");
      return;
    }
    try {
      this.plugin.store.activity.record("duck");
      await openDuckBrowser(video.id);
      await this.plugin.store.recordVideoOpened(video.id);
    } catch {
      new Notice("Couldn’t open DuckDuckGo for Mac. Check the installation or choose another player.");
    }
  }

  private playEmbedded(video: VideoItem): void {
      const modal = new Modal(this.app);
      this.plugin.store.activity.record("embed");
      modal.modalEl.addClass("opentube-player");
      modal.titleEl.setText(video.title);
      modal.contentEl.createEl("iframe", {attr:{
        src:"https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.id),
        title:video.title, allow:"encrypted-media; picture-in-picture; fullscreen",
        referrerpolicy:"strict-origin-when-cross-origin", allowfullscreen:""
      }});
      modal.contentEl.createEl("p", {text:"If YouTube blocks playback here, open the video in your browser."});
      modal.contentEl.createEl("button",{text:"Open in browser"}).addEventListener("click", () => {
        modal.close();
        void this.openVideoOnYouTube(video);
      });
      if (Platform.isMacOS) modal.contentEl.createEl("button",{text:"Open in DuckDuckGo"}).onclick = () => {
        modal.close();
        void this.openDuck(video);
      };
      modal.contentEl.createEl("button",{text:"Close player"}).onclick = () => modal.close();
      modal.onClose = () => modal.contentEl.empty();
      modal.open();
      void this.plugin.store.recordVideoOpened(video.id);
  }

  private async openVideoOnYouTube(video: VideoItem): Promise<void> {
    // Strictly records lastOpenedAt ONLY — NEVER marks video as watched!
    await this.plugin.store.recordVideoOpened(video.id);
    this.plugin.store.activity.record("browser");
    this.rootEl.ownerDocument.defaultView?.open(buildWatchUrl(video.id), "_blank", "noopener,noreferrer");
  }

  private async openNoteSafely(video: VideoItem): Promise<void> {
    try { await this.createOrOpenVideoNote(video); }
    catch (error) { new Notice(error instanceof Error ? error.message : String(error)); }
  }

  private async createOrOpenVideoNote(
    video: VideoItem,
    personalNotes = "",
  ): Promise<void> {
    const channel = this.plugin.store.getChannel(video.channelId);
    const colPath = channel?.collectionId
      ? this.plugin.store.getCollectionPath(channel.collectionId)
      : "";
    const settings = this.plugin.store.getSettings();

    const result = await this.plugin.noteService.createOrUpdateVideoNote(
      video,
      channel,
      colPath,
      settings,
      personalNotes,
    );
    await this.plugin.store.linkVideoNote(video.id, result.path);
    new Notice(
      result.created
        ? `Created Bases-compatible note: ${result.path}`
        : personalNotes ? "Appended to video note." : "Updated video note properties.",
    );

    const file = this.app.vault.getAbstractFileByPath(result.path);
    if (file instanceof TFile) {
      await this.app.workspace.getLeaf("tab").openFile(file);
    }
  }

  private async saveToOpenMarks(video: VideoItem): Promise<void> {
    const channel = this.plugin.store.getChannel(video.channelId);
    const colPath = channel?.collectionId
      ? this.plugin.store.getCollectionPath(channel.collectionId)
      : "";
    try {
      await this.saveBookmark(video,colPath);
    } catch (error) {
      new Notice("Bookmark save failed. " + (error instanceof Error ? error.message : String(error)));
    }
  }

  private async saveBookmark(video: VideoItem, colPath: string): Promise<void> {
    const res = await this.plugin.openMarksBridge.saveVideo(
      video,
      colPath,
      this.plugin.store.getSettings(),
    );

    if (res.status === "saved" || res.status === "duplicate") {
      await this.plugin.store.markSavedToOpenMarks(video.id, res.ref);
    }
    new Notice(res.message);
    if (res.status === "duplicate" && res.ref?.endsWith(".md")) {
      const bookmark = this.app.vault.getAbstractFileByPath(res.ref);
      if (bookmark instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(bookmark);
    }
  }

  private async refreshSingleChannel(channelId: string): Promise<void> {
    const res = await this.plugin.refreshService.refreshChannel(channelId);
    if (res.ok) {
      new Notice(
        `Refreshed "${res.channelTitle}": ${res.newVideosCount} new video${res.newVideosCount === 1 ? "" : "s"}.` + historySummary([res]),
      );
    } else {
      new Notice(
        `Failed to refresh "${res.channelTitle}": ${res.error}${res.fromCacheFallback ? " (showing cached videos)" : ""}`,
      );
    }
  }

  private async refreshAllChannels(failedOnly = false): Promise<void> {
    const summary = await this.plugin.refreshService.refreshAll({ failedOnly });
    if (summary.totalChannels === 0) {
      new Notice("No channels to refresh.");
      return;
    }
    new Notice(
      `OpenTube refresh complete: ${summary.newVideosTotal} new video${summary.newVideosTotal === 1 ? "" : "s"} (${summary.succeeded}/${summary.totalChannels} succeeded).` + historySummary(summary.results),
    );
  }
}
