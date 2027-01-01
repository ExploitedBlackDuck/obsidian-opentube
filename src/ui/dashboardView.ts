import { isDesktopCaptionSupported } from "../services/ytDlpCaptions";
import { CourseModal } from "./courseModal";
import { RemoveBookmarkModal } from "./removeBookmark";
import { actionMessage, statusLabel, formatMessage, uiLocale, t } from "./i18n";
import { jump, videoId } from "../services/transcripts";
import { sanitizeText } from "../security/sanitizer";
import { openNote } from "./openNote";
import { TranscriptModal, playerTranscript } from "./transcriptModal";
import { captureControls } from "./capture";
import { dismissTouchKeyboard, isIpadEnvironment } from "./ipadEditor";
import { clock, formatOf } from "../services/videoFormat";
import { buildWatchUrl, buildFallbackThumbnailUrl, validateThumbnailUrl } from "../security/urlValidator";
import { firstNoteGuide, setup, shortcuts, privacy } from "./tools";
import { HealthModal } from "./health";
import { Menu, Modal, ItemView, Notice, Scope, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type OpenTubePlugin from "../main";
import {
  Channel,
  Collection,
  DateRangeFilter,
  getChannelCollectionIds,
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

export const OPENTUBE_VIEW_TYPE = "opentube-clipper-beta-dashboard-view";

function moreButton(parent: HTMLElement, label: string, populate: (menu: Menu) => void): void {
  const button = parent.createEl("button", {cls:"opentube-icon-btn ot-more",
    attr:{"aria-label":label, title:label, "aria-haspopup":"menu"}});
  setIcon(button,"more-horizontal");
  button.onclick = event => {
    event.stopPropagation();
    const menu = new Menu();
    populate(menu);
    const {left,bottom} = button.getBoundingClientRect();
    menu.showAtPosition({x:left,y:bottom},button.ownerDocument);
  };
}

function historySummary(results: {historyAdded?:number; historyUnavailable?:boolean}[]): string {
  const added = results.reduce((sum,r) => sum + (r.historyAdded ?? 0), 0);
  const unavailable = results.filter(r => r.historyUnavailable).length;
  const checked = results.filter(r => r.historyAdded !== undefined).length;
  return (checked ? formatMessage("historyDone",{checked,added}) : "") +
    (unavailable ? formatMessage("feedsUnavailable",{count:unavailable}) : "");
}

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const now = Date.now();
  const diffMs = now - ts;
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours >= 0 && diffHours < 1) return t("now");
  if (diffHours >= 1 && diffHours < 24) return formatMessage("hoursAgo",{hours:diffHours});
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return t("dayAgo");
  if (diffDays > 1 && diffDays < 7) return formatMessage("daysAgo",{days:diffDays});
  return new Date(ts).toLocaleDateString(uiLocale(), {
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
    // Obsidian 1.7 can handle Escape before the search input receives keydown.
    this.scope = new Scope(this.app.scope);
    this.scope.register([], "Escape", evt => {
      if (!this.searchInputEl || evt.target !== this.searchInputEl) return;
      this.handleKeyDown(evt);
      return false;
    });
    const settings = this.plugin.store.getSettings();
    this.controller = new DashboardController({
      sidebarSection: "unwatched",
      viewMode: settings.defaultViewMode,
      sortOrder: settings.defaultSortOrder,
    });
    this.refreshState = this.plugin.refreshService.getRuntimeState();
  }

  private isIpad(): boolean {
    return isIpadEnvironment(this.containerEl?.ownerDocument?.defaultView);
  }

  private finishSidebarSelect(): void {
    this.rootEl?.classList?.remove("ot-toggle");
    if (!this.isIpad()) {
      this.rootEl?.focus?.({ preventScroll: true });
    }
  }

  getViewType(): string {
    return OPENTUBE_VIEW_TYPE;
  }

  getDisplayText(): string {
    if (this.plugin.manifest?.id === "opentube-clipper-beta") return this.plugin.manifest.name;
    return this.isIpad() ? `OpenTube · ${t("ipadBetaLabel")}` : "OpenTube";
  }

  getIcon(): string {
    return "play-circle";
  }

  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("opentube-view-container");

    this.rootEl = container.createDiv({ cls: "opentube-dashboard" });
    if (this.isIpad()) this.rootEl.addClass("is-ipad");
    this.rootEl.setAttr("tabindex", "0");

    this.sidebarEl = this.rootEl.createDiv({ cls: "opentube-sidebar" });
    const mainPane = this.rootEl.createDiv({ cls: "opentube-main" });
    this.saveWarning = mainPane.createDiv({ cls: "opentube-save-warning", attr: { role: "alert" } });
    this.renderSaveWarning();
    this.mainHeaderEl = mainPane.createDiv({ cls: "opentube-header" });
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
    this.saveWarning.createSpan({ text: t("unsaved") });
    const retry = this.saveWarning.createEl("button", { text: t("retrySave") });
    retry.addEventListener("click", () => {
      retry.disabled = true;
      void this.plugin.store.retrySave().catch(() => false).then(saved => {
        if (saved) return;
        new Notice(t("stillUnsaved"));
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
              const replacement = this.buildVideoItemElement(video, existingEl.parentElement ?? this.contentElArea);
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
    const brand = this.sidebarEl.createDiv({ cls: "opentube-brand" });
    const brandTitle = brand.createDiv({ cls: "opentube-brand-title" });
    const iconSpan = brandTitle.createSpan({ cls: "opentube-brand-icon" });
    setIcon(iconSpan, "play-circle");
    brandTitle.createSpan({ text: "OpenTube" });
    if (this.isIpad()) {
      brandTitle.createSpan({
        cls: "ot-ipad-beta-badge",
        text: t("ipadBetaLabel"),
        attr: { title: t("ipadBetaInfo") },
      });
    }

    const addBtn = brand.createEl("button", {
      cls: "opentube-icon-btn",
      attr: { "aria-label": t("addYoutube"), title: t("addYoutube") },
    });
    setIcon(addBtn, "plus");
    addBtn.addEventListener("click", () => this.openAddChannelModal());

    // Smart queues
    const queueGroup = this.sidebarEl.createDiv({ cls: "opentube-nav-group" });
    queueGroup.createDiv({ cls: "opentube-nav-heading", text: t("libraryNav") });

    this.addNavItem(queueGroup, {
      icon: "inbox",
      label: t("queue"),
      count: counts.unwatchedQueue,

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
      label: t("watchLater"),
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
      label: t("history"),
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
      label: t("allNav"),
      count: counts.all,
      active:
        !this.isShortcutActive("new") &&
        !this.isShortcutActive("watching") &&
        !this.isShortcutActive("hidden") &&
        this.controller.state.sidebarSection === "all" &&
        !this.controller.state.channelId &&
        !this.controller.state.collectionId,
      onClick: () => {
        this.controller.selectSidebarSection("all");
        this.renderAll();
      },
    });

    this.shortcuts = queueGroup.createDiv({cls:"opentube-shortcuts"});
    const shortcutDefs: Array<["new" | "watching" | "hidden", string, number]> = [
      ["new", t("newStatus"), counts.newTotal],
      ["watching", t("continueWatching"), counts.watching],
    ];
    if ((counts.hiddenTotal ?? 0) > 0 || this.isShortcutActive("hidden")) {
      shortcutDefs.push(["hidden", t("hiddenVideos"), counts.hiddenTotal ?? 0]);
    }
    for (const [status, label, count] of shortcutDefs) {
      const active = this.isShortcutActive(status);
      const chip = this.shortcuts.createEl("button", {
        text: label, attr: { "data-status": status, "aria-pressed": String(active), title: t("wholeLibrary") },
      });
      chip.createSpan({ text: String(count) });
      chip.onclick = () => {
        this.controller.openShortcut(status);
        this.renderAll();
        this.finishSidebarSelect();
      };
    }

    if (data.savedSearches?.length) {
      const saved = this.sidebarEl.createDiv({cls:"opentube-nav-group"});
      saved.createDiv({cls:"opentube-nav-heading",text:t("savedSearches")});
      for (const {name,query} of data.savedSearches) {
        const row = saved.createDiv({cls:"ot-saved"});
        row.createEl("button",{text:name,attr:{title:name}}).onclick = () => {
          if ((query.channelId && !data.channels[query.channelId]) ||
              (query.collectionId && !data.collections[query.collectionId])) {
            new Notice(t("missingSearch"));
            return;
          }
          Object.assign(this.controller.state, query, { visibleLimit:120, selectedVideoId:null });
          this.renderAll();
          this.finishSidebarSelect();
        };
        const remove = row.createEl("button",{attr:{"aria-label":t("removeNamed")+name,title:t("removeSaved")}});
        setIcon(remove,"x");
        remove.onclick = async () => {
          const dialog = new Modal(this.app);
          dialog.contentEl.createEl("p",{text:t("removeQuestion")+name+t("removeRest")});
          dialog.contentEl.createEl("button",{text:t("removeSearch")}).onclick = async () => {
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
      group.createDiv({cls:"opentube-nav-heading", text:t("favorites")});
      for (const channel of favorites) this.renderChannelRow(group,channel,0,counts);
    }

    // Nested Collections & Channels
    const colGroup = this.sidebarEl.createDiv({ cls: "opentube-nav-group" });
    const colHeader = colGroup.createDiv({ cls: "opentube-nav-heading-row" });
    colHeader.createSpan({ cls: "opentube-nav-heading", text: t("collections") });
    const newColBtn = colHeader.createEl("button", {
      cls: "opentube-mini-btn",
      attr: { "aria-label": t("newCollection"), title: t("newCollection") },
    });
    setIcon(newColBtn, "folder-plus");
    newColBtn.addEventListener("click", () => {
      new CollectionModal(this.app, this.plugin.store).open();
    });

    const collections = this.plugin.store.listCollections();

    const children = new Map<string | null, Collection[]>();
    const members = new Map<string, Channel[]>();
    for (const col of collections) {
      if (!children.has(col.parentId)) children.set(col.parentId, []);
      children.get(col.parentId)!.push(col);
    }
    const rootChannels: Channel[] = [];
    for (const channel of channels) {
      const assignedIds = getChannelCollectionIds(channel, data.collections);
      if (assignedIds.length === 0) {
        rootChannels.push(channel);
        continue;
      }
      for (const cid of assignedIds) {
        if (!members.has(cid)) members.set(cid, []);
        members.get(cid)!.push(channel);
      }
    }
    const renderCollectionTree = (parentId: string | null, depth: number) => {
      const childCols = children.get(parentId) ?? [];
      for (const col of childCols) {
        this.renderCollectionRow(colGroup, col, depth, counts);
        if (!col.collapsed) {
          renderCollectionTree(col.id, depth + 1);
          const colChannels = members.get(col.id) ?? [];
          for (const ch of colChannels) {
            this.renderChannelRow(colGroup, ch, depth + 1, counts, col);
          }
        }
      }
    };

    renderCollectionTree(null, 0);

    // Uncategorized channels
    if (rootChannels.length > 0) {
      if (collections.length > 0) {
        colGroup.createDiv({
          cls: "opentube-nav-subheading",
          text: t("uncategorized"),
        });
      }
      for (const ch of rootChannels) {
        this.renderChannelRow(colGroup, ch, 0, counts);
      }
    }

    if (channels.length === 0) {
      const emptyHint = colGroup.createDiv({ cls: "opentube-sidebar-empty" });
      emptyHint.setText(t("noChannels"));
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
        text: formatMessage("newBadge",{count:opts.newCount}),
      });
    }
    badges.createSpan({ cls: "opentube-badge", text: String(opts.count) });

    row.addEventListener("click", () => { opts.onClick(); this.finishSidebarSelect(); });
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
      attr:{"aria-expanded":String(!col.collapsed),"aria-label":(col.collapsed ? t("expand") : t("collapse"))+col.name}});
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
        attr: { title: newCnt === 1 ? t("newOne") : formatMessage("newVideos",{count:newCnt}) },
      });
    } else if (unwatchedCnt > 0) {
      right.createSpan({ cls: "opentube-badge", text: String(unwatchedCnt) });
    }

    const editBtn = right.createEl("button", {
      cls: "opentube-row-action",
      attr: { "aria-label": t("editCollection"), title: t("editCollection") },
    });
    setIcon(editBtn, "pencil");
    editBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      new CollectionModal(this.app, this.plugin.store, col).open();
    });

    row.addEventListener("click", () => {
      this.controller.selectCollection(col.id);
      this.renderAll();
      this.finishSidebarSelect();
    });
  }

  private renderChannelRow(
    parent: HTMLElement,
    channel: Channel,
    depth: number,
    counts: LibraryCounts,
    inCollection?: Collection,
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
      ic.setAttr("title", formatMessage("failureTitle",{error:channel.lastError}));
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
      attr: {title: total + t("savedCount") + newCnt + t("newCount") + unwatchedCnt + t("unseenCount"),
        "aria-label": total + t("videoCount") + newCnt + t("newSuffix")},
    });

    const refreshBtn = right.createEl("button", {
      cls: "opentube-row-action",
      attr: { "aria-label": t("refreshChannel"), title: t("refreshChannel") },
    });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.refreshSingleChannel(channel.id);
    });

    const cfgBtn = right.createEl("button", {
      cls: "opentube-row-action",
      attr: { "aria-label": t("channelSettings"), title: t("channelSettings") },
    });
    setIcon(cfgBtn, "sliders-horizontal");
    cfgBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.editChannel(channel);
    });

    if (inCollection) {
      const colPath = this.plugin.store.getCollectionPath(inCollection.id) || inCollection.name;
      const unlinkLabel = formatMessage("removeFromCollection", { collection: colPath });
      const unlinkBtn = right.createEl("button", {
        cls: "opentube-row-action ot-remove-membership",
        attr: { "aria-label": unlinkLabel, title: unlinkLabel },
      });
      setIcon(unlinkBtn, "folder-minus");
      unlinkBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        void this.plugin.store.removeChannelFromCollection(channel.id, inCollection.id);
      });
    }

    row.addEventListener("click", () => {
      this.controller.selectChannel(channel.id);
      this.renderAll();
      this.finishSidebarSelect();
    });
  }

  // ---------- Header & Filter Bar ----------

  private renderHeader(): void {
    this.mainHeaderEl.empty();
    const state = this.controller.state;
    const data = this.plugin.store.getData();

    let heading = t("queue");
    let subtext = "";

    if (state.channelId && data.channels[state.channelId]) {
      const ch = data.channels[state.channelId];
      heading = ch.title;
      subtext = ch.lastError
        ? formatMessage("cachedError",{error:ch.lastError})
        : ch.lastSuccessfulRefreshAt
          ? formatMessage("updatedAt",{when:formatShortDate(ch.lastSuccessfulRefreshAt)})
          : t("notRefreshed");
    } else if (state.collectionId && data.collections[state.collectionId]) {
      heading = this.plugin.store.getCollectionPath(state.collectionId);
      subtext = t("nested");
    } else {
      const sectionNames: Record<SidebarSection, string> = {
        unwatched: t("queue"),
        watch_later: t("watchLater"),
        watched: t("history"),
        all: t("discovered"),
      };
      heading = sectionNames[state.sidebarSection];
      subtext = data.lastGlobalRefreshAt
        ? formatMessage("lastCheck",{when:formatShortDate(data.lastGlobalRefreshAt)})
        : t("feeds");
    }

    const nav = this.mainHeaderEl.createEl("button", {
      cls: "opentube-icon-btn", attr: { title: t("toggleLibrary"), "aria-label": t("toggleLibrary") },
    });
    setIcon(nav, "panel-left");
    nav.onclick = () => this.rootEl.classList.toggle("ot-toggle");
    const titleWrap = this.mainHeaderEl.createDiv({ cls: "opentube-header-title-wrap" });
    titleWrap.createEl("h2", { cls: "opentube-header-title", text: heading });
    titleWrap.createDiv({ cls: "opentube-header-sub", text: subtext });

    const actions = this.mainHeaderEl.createDiv({ cls: "opentube-header-actions" });

    const current = state.channelId ? data.channels[state.channelId] : undefined;
    const clearNew = () => {
      const ids = new Set(this.visibleVideos.map(video => video.id));
      void this.plugin.store.markNewAsUnwatched(ids).then(changed => {
        new Notice(changed ? formatMessage("movedNew",{count:changed}) : t("nothingNew"));
      }).catch((error: unknown) => { new Notice(String(error)); });
    };

    actions.createEl("button",{cls:"opentube-btn mod-cta",text:t("paste")})
      .addEventListener("click", () => this.pasteVideo());
    const addBtn = actions.createEl("button", {
      cls: "opentube-btn",
      text: t("addSource"),
    });
    addBtn.addEventListener("click", () => this.openAddChannelModal());

    actions.createEl("button", {cls:"opentube-btn", text:t("courses")})
      .addEventListener("click", () => this.openCourses());
    const progress = this.refreshState.progress;
    const refreshBtn = actions.createEl("button", {
      cls: `opentube-btn${this.refreshState.isGlobalRefreshing ? " is-busy" : ""}`,
      text: this.refreshState.isGlobalRefreshing
        ? (progress ? formatMessage("checkingCount",{done:progress.completed,total:progress.total}) : t("refreshing"))
        : state.channelId
          ? t("refreshOne")
          : t("refreshAll"),
    });
    refreshBtn.disabled = this.refreshState.isGlobalRefreshing;
    refreshBtn.addEventListener("click", () => {
      if (state.channelId) {
        void this.refreshSingleChannel(state.channelId);
      } else {
        void this.refreshAllChannels();
      }
    });

    moreButton(actions,t("libraryActions"), menu => {
      menu.addItem(i => i.setTitle(t("searchLibrary")).setIcon("file-search")
        .onClick(() => new TranscriptModal(this.plugin).open()));
      if (current) {
        menu.addItem(i => i.setTitle(t("editChannel")).setIcon("pencil").onClick(() => this.editChannel(current)));
        menu.addItem(i => i.setTitle(current.favorite ? t("removeFavorite") : t("addFavorite"))
          .setIcon("star").onClick(() => void this.plugin.store.updateChannel(current.id,{favorite:!current.favorite})));
      }
      const failed = Object.values(data.channels).filter(ch => ch.lastError && !ch.paused);
      if (!current && !progress && failed.length) {
        menu.addItem(i => i.setTitle(formatMessage("retryFailed",{count:failed.length}))
          .setIcon("refresh-cw").onClick(() => void this.refreshAllChannels(true)));
      }
      menu.addItem(i => i.setTitle(t("health")).setIcon("activity")
        .onClick(() => new HealthModal(this.app, this.plugin).open()));
      menu.addItem(i => i.setTitle(t("transfer")).setIcon("arrow-up-down")
        .onClick(() => new ImportExportModal(this.app, this.plugin.store).open()));
      menu.addItem(i => i.setTitle(t("openBase")).setIcon("table").onClick(async () => {
        try {
          const path = await this.plugin.ensureVideoBase();
          if (!path) return;
          const file = this.app.vault.getAbstractFileByPath(path);
          if (file instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(file);
        } catch { new Notice(t("actionError")); }
      }));
      menu.addSeparator();
      menu.addItem(i => i.setTitle(t("clearNew")).setIcon("check-check").onClick(clearNew));
    });
  }

  private renderFilterBar(): void {
    this.filterBarEl.empty();
    const state = this.controller.state;

    // Search box
    const searchWrap = this.filterBarEl.createDiv({ cls: "opentube-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "opentube-search-icon" });
    setIcon(searchIcon, "search");
    this.searchInputEl = searchWrap.createEl("input", {
      type: "search",
      cls: "opentube-search-input",
      value: state.search,
      attr: {
        placeholder: t("searchHint"),
        "aria-label": t("searchVideos"),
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
    this.searchInputEl.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        syncSearch();
        dismissTouchKeyboard(this.searchInputEl);
      }
    });

    const save = this.filterBarEl.createEl("button",{cls:"opentube-icon-btn",attr:{title:t("saveSearch"),"aria-label":t("saveSearch")}});
    setIcon(save,"bookmark-plus");
    save.onclick = () => {
      const query = this.controller.toVideoQuery();
      const modal = new Modal(this.app);
      const form = modal.contentEl.createEl("form");
      form.createEl("h3",{text:t("saveCurrent")});
      const input = form.createEl("input",{attr:{placeholder:t("searchName"),"aria-label":t("searchName"),maxlength:"80"}});
      input.required = true;
      form.createEl("button",{text:t("save"),type:"submit",cls:"mod-cta"});
      form.onsubmit = async event => {
        event.preventDefault();
        if (await this.plugin.store.saveSearch(input.value,query)) modal.close();
        else new Notice(t("uniqueName"));
      };
      modal.open();
      input.focus();
    };

    const select = this.filterBarEl.createEl("button",{text:this.selecting ? t("done") : t("choose")});
    select.onclick = () => {
      this.selecting = !this.selecting;
      this.checked.clear();
      this.renderFilterBar();
      this.renderVideoList();
    };

    const formats = this.filterBarEl.createEl("select",{cls:"opentube-select",
      attr:{"aria-label":t("format"),title:t("estimate")}});
    for (const [value,label] of [["all",t("formats")],["video",t("formatVideos")],["short",t("shorts")],["live",t("live")]] as const) {
      formats.createEl("option",{value,text:label}).selected = state.format === value;
    }
    formats.onchange = () => {
      state.format = formats.value as typeof state.format;
      state.visibleLimit = 120;
      this.renderVideoList();
      this.renderFooter();
    };

    // Status filter
    const statusSelect = this.filterBarEl.createEl("select", {
      cls: "opentube-select",
      attr: { "aria-label": t("filterStatus") },
    });
    const statusOptions: Array<[StatusFilter, string]> = [
      ["all", t("allStatus")],
      ["unwatched_queue", t("queue")],
      ["new", t("newStatus")],
      ["unwatched", t("unwatched")],
      ["watching", t("watching")],
      ["watched", t("watched")],
      ["watch_later", t("watchLater")],
      ["hidden", t("hiddenVideos")],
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
      attr: { "aria-label": t("filterDate") },
    });
    const dateOptions: Array<[DateRangeFilter, string]> = [
      ["all", t("anyDate")],
      ["today", t("today")],
      ["7d", t("week")],
      ["30d", t("month")],
      ["90d", t("quarter")],
      ["year", t("year")],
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
      attr: { "aria-label": t("sort") },
    });
    const sortOptions: Array<[SortOrder, string]> = [
      ["newest", t("newest")],
      ["oldest", t("oldest")],
      ["channel", t("channelAZ")],
      ["title", t("titleAZ")],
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
      attr: { "aria-label": t("gridLabel"), title: t("gridHint") },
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
      attr: { "aria-label": t("listLabel"), title: t("listHint") },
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
    this.bulkBar.createSpan({text:this.checked.size+t("selectedCount"),attr:{"aria-live":"polite"}});
    const choose = (videos: VideoItem[]) => {
      this.checked = new Set(videos.map(v => v.id));
      this.renderVideoList();
    };
    this.bulkBar.createEl("button",{text:t("loaded")+loaded.length+")"}).onclick = () => choose(loaded);
    if (loaded.length < this.visibleVideos.length) {
      this.bulkBar.createEl("button",{text:t("allMatches")+this.visibleVideos.length+")"}).onclick = () => choose(this.visibleVideos);
    }
    this.bulkBar.createEl("button",{text:t("clear")}).onclick = () => choose([]);
    const picker = this.bulkBar.createEl("select",{attr:{"aria-label":t("bulk")}});
    for (const [value,text] of [
      ["",t("chooseAction")],
      ["watched",t("bulkWatch")],
      ["unwatched",t("bulkUnwatch")],
      ["watching",t("markWatching")],
      ["later",t("addLater")],
      ["remove_later",t("removeLater")],
      ["keep",t("keepVideo")],
      ["hide",t("hideVideo")],
      ["reset_filter",t("resetVideoFilter")],
    ]) {
      picker.createEl("option",{value,text});
    }
    const apply = this.bulkBar.createEl("button",{text:t("apply"),cls:"mod-cta"});
    apply.disabled = true;
    picker.onchange = () => { apply.disabled = !picker.value || !this.checked.size; };
    apply.onclick = async () => {
      const ids = new Set(this.checked);
      apply.disabled = true;
      try {
        const count = await this.plugin.store.bulkUpdate(
          ids,
          picker.value as WatchStatus | "later" | "remove_later" | "keep" | "hide" | "reset_filter",
        );
      this.checked.clear();
      this.renderVideoList();
      new Notice(this.plugin.store.hasSaveError ? t("memoryOnly") : count === 1 ? t("updatedOne") : t("updated")+count+t("videoSuffix"));
      } catch (e) { apply.disabled = false; new Notice(String(e)); }
    };
  }

  private renderVideoList(): void {
    this.contentElArea.empty();
    this.cardElements.clear();

    const data = this.plugin.store.getData();
    this.visibleVideos = queryVideos(data, this.controller.toVideoQuery());
    this.rootEl?.classList.toggle("ot-welcome", !Object.keys(data.channels).length && !Object.keys(data.videos).length);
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
        welcome: [t("welcome"), t("welcomeInfo")],
        refreshing: [t("checkingUploads"), t("respond")],
        fetch: [t("noUploads"), t("refreshHint")],
        filtered: [t("noVideos"), t("resetHint")],
        scope: [t("noSelection"), t("differentChannel")],
        unwatched: [t("caughtUp"), t("queueEmpty")],
        watch_later: [t("laterEmpty"), t("laterHint")],
        watched: [t("historyEmpty"), t("historyHint")],
        all: [t("emptyList"), t("checkChannels")],
      };
      const [heading, description] = messages[state];
      empty.createEl("h3", { text: heading });
      empty.createEl("p", { text: description });
      if (state === "welcome") firstNoteGuide(empty);
      const actions = empty.createDiv({ cls: "opentube-empty-actions" });
      const button = (text: string, action: () => void) => {
        const btn = actions.createEl("button", { text });
        btn.addEventListener("click", action);
        return btn;
      };
      if (state === "welcome") {
        button(t("paste"), () => this.pasteVideo()).addClass("mod-cta");
        button(t("guided"), () => setup(this.plugin));
        button(t("courses"), () => this.openCourses());
        button(t("addChannel"), () => this.openAddChannelModal());
        button(t("importLibrary"), () => new ImportExportModal(this.app, this.plugin.store).open());
        this.renderThumbnailChoice(empty, false);
      } else if (state === "fetch") {
        button(t("refreshAllEmpty"), () => void this.refreshAllChannels());
      } else if (state !== "refreshing") {
        button(state === "filtered" ? t("clearFilters") : t("showAll"), () => {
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
      const el = this.buildVideoItemElement(video, container);
      this.cardElements.set(video.id, el);
    }

    if (this.visibleVideos.length > limit) {
      const moreWrap = this.contentElArea.createDiv({ cls: "opentube-load-more" });
      const btn = moreWrap.createEl("button", {
        cls: "opentube-btn",
        text: formatMessage("more",{count:this.visibleVideos.length - limit}),
      });
      btn.addEventListener("click", () => {
        this.controller.state.visibleLimit += 120;
        this.renderVideoList();
        this.renderFooter();
      });
    }
  }

  private renderThumbnailChoice(parent: HTMLElement, compact: boolean): void {
    const images = this.plugin.store.getSettings().loadRemoteThumbnails;
    const choice = parent.createDiv({cls:compact ? "ot-thumbnail-choice ot-thumbnail-compact" : "ot-thumbnail-choice"});
    if (!compact) {
      const label = choice.createDiv();
      label.createEl("strong", {text:t("thumbnailChoice")});
      label.createDiv({text:t("thumbnailHelp")});
    }
    const state = images ? t("thumbOn") : t("thumbOff");
    const toggle = choice.createEl("button", {
      text: compact ? t("thumbnailChoice") + " · " + state : state,
      attr: {role:"switch", "aria-checked":String(images), "aria-label":t("thumbnailChoice"),
        title:t("thumbnailHelp"), "aria-description":t("thumbnailHelp")},
    });
    toggle.addEventListener("click", () => {
      toggle.disabled = true;
      void this.plugin.store.updateSettings({loadRemoteThumbnails: !images}).then(() => {
        const region = compact ? this.footerEl : this.contentElArea;
        region.querySelector<HTMLButtonElement>(".ot-thumbnail-choice button")?.focus({preventScroll:true});
      }).catch(() => {
        toggle.disabled = false;
        new Notice(t("stillUnsaved"));
      });
    });
  }

  private buildVideoItemElement(video: VideoItem, parent: HTMLElement = this.contentElArea): HTMLElement {
    const isGrid = this.controller.state.viewMode === "grid";
    const isSelected = this.controller.state.selectedVideoId === video.id;
    const settings = this.plugin.store.getSettings();

    const item = parent.createEl("article");
    item.className = `opentube-video ${isGrid ? "is-grid" : "is-list"} status-${video.watchStatus}${isSelected ? " is-selected" : ""}`;
    item.dataset.videoId = video.id;

    item.addEventListener("click", () => {
      this.setSelectedVideo(video.id);
    });

    // Thumbnail (grid & compact thumbnail in list)
    const thumbWrap = item.createEl("button",{ cls: "opentube-thumb-wrap",attr:{"aria-label":t("playTitle") + video.title} });
    thumbWrap.setAttr("title", t("defaultPlay"));
    thumbWrap.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.setSelectedVideo(video.id);
      this.playDefault(video);
    });

    if (settings.loadRemoteThumbnails) {
      const fallback = buildFallbackThumbnailUrl(video.id);
      const source = validateThumbnailUrl(video.thumbnailUrl, video.id) ?? fallback;
      let retry = source !== fallback;
      const img = thumbWrap.createEl("img", {
        cls: "opentube-thumb",
        attr: {
          alt: video.title,
          loading: "lazy",
          referrerpolicy: "no-referrer",
        },
      });
      img.addEventListener("load", () => this.plugin.store.activity.record("image"));
      img.addEventListener("error", () => {
        // Only retry a distinct feed URL once, while this card is still in the dashboard.
        if (retry && img.isConnected && this.plugin.store.getSettings().loadRemoteThumbnails) {
          retry = false;
          img.src = fallback;
          return;
        }
        img.remove();
        this.renderThumbPlaceholder(thumbWrap, video);
      });
      img.src = source;
    } else {
      this.renderThumbPlaceholder(thumbWrap, video);
    }

    // Status pill overlay
    thumbWrap.createSpan({
      cls: `opentube-status-pill pill-${video.watchStatus}`,
      text: statusLabel(video.watchStatus),
    });

    if (video.watchLater) {
      thumbWrap.createSpan({
        cls: "opentube-wl-pill",
        text: t("watchLater"),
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
        title: t("defaultOpen"),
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
      attr: { title: video.courseOrigin ? t("courses") : formatMessage("filterChannel",{channel:video.channelTitle}) },
    });
    chBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      if (video.courseOrigin) return this.openCourses();
      this.controller.selectChannel(this.plugin.store.getChannel(video.channelId) ? video.channelId : video.playlistIds?.[0] ?? video.channelId);
      this.renderAll();
    });

    metaRow.createSpan({ cls: "opentube-dot", text: "•" });
    metaRow.createSpan({
      cls: "opentube-date",
      text: (video.courseOrigin ? t("courseImported")+" " : "") + formatShortDate(video.publishedAt),
      attr: { title: new Date(video.publishedAt).toLocaleString() },
    });

    const kind = formatOf(video);
    if (kind !== "video") metaRow.createSpan({cls:"opentube-archived-tag", text:kind === "live" ? t("live") : t("short")});
    if (video.durationSeconds && this.controller.state.viewMode === "list")
      metaRow.createSpan({cls:"ot-time-inline",text:clock(video.durationSeconds)});
    if (!video.inLatestFeed) {
      metaRow.createSpan({
        cls: "opentube-archived-tag",
        text: t("archived"),
        attr: {
          title:
            t("archivedHelp"),
        },
      });
    }
    if (video.filterOverride === "keep") {
      metaRow.createSpan({ cls: "opentube-archived-tag", text: t("keptTag") });
    } else if (video.filterOverride === "hide") {
      metaRow.createSpan({ cls: "opentube-archived-tag", text: t("hiddenVideos") });
    } else if (this.controller.state.status === "hidden") {
      metaRow.createSpan({ cls: "opentube-archived-tag", text: t("filteredTag") });
    }

    // Quick actions
    const actions = body.createDiv({ cls: "opentube-video-actions" });

    if (this.selecting) {
      const box = actions.createEl("input",{type:"checkbox",attr:{"aria-label":t("selectTitle")+video.title}});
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
    const play = actions.createEl("button", {cls:"opentube-mini-btn",
      attr:{"aria-label":t("playWith"),title:t("playWith")}});
    setIcon(play, "play");
    play.addEventListener("click", evt => {
      evt.stopPropagation();
      this.choosePlayer(video);
    });

    const noteBtn = actions.createEl("button", {
      cls: `opentube-mini-btn${video.notePath ? " is-active" : ""}`,
      attr: {
        "aria-label": video.notePath ? t("openSync") : t("createObsidian"),
        title: video.notePath ? t("syncHint") : t("createHint"),
      },
    });
    setIcon(noteBtn, "file-text");
    noteBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.openNoteSafely(video);
    });

    noteBtn.createSpan({text:t("shortNote")});
    const wlBtn = actions.createEl("button", {
      cls: `opentube-mini-btn${video.watchLater ? " is-active" : ""}`,
      attr: {
        "aria-label": video.watchLater ? t("removeWatchLater") : t("addWatchLater"),
        title: t("laterToggle"),
      },
    });
    setIcon(wlBtn, "clock");
    wlBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      void this.plugin.store.toggleWatchLater(video.id);
    });

    moreButton(actions,t("videoActions"),menu => {
      menu.addItem(i => i.setTitle(t("details")).setIcon("info").onClick(() => {
          new VideoDetailModal(this.app, video, {
            drafts: this.plugin.drafts,
            onMetadata: (format, seconds) => this.plugin.store.setVideoMetadata(video.id,format,seconds),
            onTranscript: v => new TranscriptModal(this.plugin,v).open(),
            onDownloadTranscript: this.plugin.canDownloadCaptions?.()
              ? async (v) => {
                  try { await this.plugin.downloadVideoCaptions(v); }
                  catch (err) { new Notice(actionMessage(err)); }
                }
              : undefined,
            onFilterOverrideChange: async (v, override) => {
              await this.plugin.store.setVideoFilterOverride(v.id, override);
            },
            onChoosePlayer: (v) => this.choosePlayer(v),
            onStatusChange: async (v, s) => {
              await this.plugin.store.setVideoStatus(v.id, s);
            },
            onToggleWatchLater: async (v) => {
              await this.plugin.store.toggleWatchLater(v.id);
            },
            checkEntry: (entry) => this.checkVideoEntry(video.id, entry),
            onCreateOrOpenNote: (v, notes) => this.createOrOpenVideoNote(v, notes),
            onSaveToOpenMarks: (v) => this.saveToOpenMarks(v),
            onRemoveBookmark: v => new RemoveBookmarkModal(this.plugin,v).open(),
          }).open();
      }));
      if (settings.openMarksEnabled) {
        menu.addItem(i => i.setTitle(video.savedToOpenMarks ? t("restoreBookmark") : t("bookmark"))
          .setIcon("bookmark").onClick(() => void this.saveToOpenMarks(video)));
      }
      if (video.savedToOpenMarks) {
        menu.addItem(i => i.setTitle(t("removeBookmark")).setIcon("bookmark-minus")
          .onClick(() => new RemoveBookmarkModal(this.plugin,video).open()));
      }
      menu.addSeparator();
      menu.addItem(i =>
        i
          .setTitle(t("keepVideo"))
          .setChecked(video.filterOverride === "keep")
          .onClick(() =>
            void this.plugin.store.setVideoFilterOverride(
              video.id,
              video.filterOverride === "keep" ? null : "keep",
            ),
          ),
      );
      menu.addItem(i =>
        i
          .setTitle(t("hideVideo"))
          .setChecked(video.filterOverride === "hide")
          .onClick(() =>
            void this.plugin.store.setVideoFilterOverride(
              video.id,
              video.filterOverride === "hide" ? null : "hide",
            ),
          ),
      );
      if (video.filterOverride) {
        menu.addItem(i =>
          i
            .setTitle(t("resetVideoFilter"))
            .onClick(() => void this.plugin.store.setVideoFilterOverride(video.id, null)),
        );
      }
      menu.addSeparator();
      for (const status of ["watched","watching","unwatched","new"] as const) {
        const title = status === "watched" ? t("markWatched") :
          status === "unwatched" ? t("markUnwatched") : statusLabel(status);
        menu.addItem(i => i.setTitle(title).setChecked(video.watchStatus === status)
          .onClick(() => void this.plugin.store.setVideoStatus(video.id,status)));
      }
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
      text: formatMessage("showing",{shown:showing,total:this.visibleVideos.length}),
    });
    if (showing > 0) this.renderThumbnailChoice(this.footerEl, true);
    this.footerEl.createEl("button",{text:t("privacy")}).onclick = () => privacy(this.plugin);
    this.footerEl.createEl("button",{text:t("shortcuts")}).onclick = () => shortcuts(this.plugin);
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
        // Keep this Escape in the dashboard. Older hosts can focus a different tab.
        evt.stopPropagation();
        this.searchInputEl.value = "";
        this.rootEl.focus({ preventScroll: true });
        this.renderVideoList();
        this.renderFooter();
      }
    }
  }

  // ---------- Actions ----------

  private openCourses(): void {
    new CourseModal(this.app, this.plugin.store, id => {
      const video = this.plugin.store.getVideo(id);
      if (video) this.playDefault(video);
    }, isDesktopCaptionSupported() ? course => this.plugin.openCourseCaptions(course) : undefined).open();
  }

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
    modal.titleEl.setText(t("playWith"));
    modal.contentEl.createEl("p", { text: video.title });
    const option = (label: string, description: string, action: () => void | Promise<void>) => {
      const row = modal.contentEl.createDiv({ cls: "opentube-player-choice" });
      row.createEl("button", { text: label }).onclick = () => {
        modal.close();
        void action();
      };
      row.createSpan({ text: description });
    };
    option(t("defaultBrowser"), t("premium"), () => void this.openVideoOnYouTube(video));
    option(t("inApp"), t("embedInfo"), () => this.playEmbedded(video));
    option(t("copy"), t("copyHelp"), async () => {
      try {
        await navigator.clipboard.writeText(buildWatchUrl(video.id));
        new Notice(t("copied"));
      } catch {
        new Notice(t("copyFailed"));
      }
    });
    modal.contentEl.createEl("button", { text: t("cancelAction") }).onclick = () => modal.close();
    modal.open();
  }

  private playDefault(video: VideoItem): void {
    const destination = this.plugin.store.getSettings().playback;
    if (destination === "ask") this.choosePlayer(video);
    else if (destination === "embedded") this.playEmbedded(video);
    else void this.openVideoOnYouTube(video);
  }

  pasteVideo(): void {
    const modal = new Modal(this.app);
    modal.titleEl.setText(t("paste"));
    const root = modal.contentEl;
    root.createEl("p",{text:t("pasteInfo")});
    const form = root.createEl("form",{cls:"ot-direct-video"});
    const url = form.createEl("input",{type:"text",attr:{placeholder:t("url"),"aria-label":t("url"),maxlength:"2048"}});
    const title = form.createEl("input",{type:"text",attr:{placeholder:t("newTitle"),"aria-label":t("videoTitle"),maxlength:"300"}});
    const error = form.createEl("p",{attr:{role:"alert"}});
    const play = form.createEl("button",{cls:"mod-cta",text:t("play")});
    play.type = "submit";
    const note = form.createEl("button",{text:t("createNote")});
    note.type = "button";
    const run = async (embed:boolean) => {
      if (play.disabled) return;
      play.disabled = note.disabled = true;
      try {
        const id = videoId(url.value);
        const video = this.plugin.store.getVideo(id) ?? {id,title:sanitizeText(title.value,300) || "YouTube video " + id};
        dismissTouchKeyboard(url);
        dismissTouchKeyboard(title);
        if (embed) {
          modal.close();
          this.playEmbedded(video);
        } else {
          await this.noteForLink(video,"",true);
          modal.close();
        }
      } catch (e) {
        error.setText(actionMessage(e,"openVideoError"));
      } finally { play.disabled = note.disabled = false; }
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (event.submitter === note) return;
      void run(true);
    };
    note.onclick = event => {
      event.preventDefault();
      void run(false);
    };
    modal.open();
    url.focus();
  }

  private async noteForLink(video:Pick<VideoItem,"id"|"title">,entry:string,open:boolean) {
    const known = this.plugin.store.getVideo(video.id);
    if (known) return this.createOrOpenVideoNote(known,entry,open);
    const path = await this.plugin.noteService.saveDirectNote(video.id,video.title,this.plugin.store.getSettings(),entry);
    if (open) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) throw Error(t("missingNote"));
      await openNote(this.app.workspace,file);
    }
  }

  private checkVideoEntry(id: string, entry: string): Promise<boolean> {
    const store = this.plugin.store;
    return this.plugin.noteService.hasDraftEntry(id, entry, store.getSettings(), store.getVideo(id));
  }

  playEmbedded(video: Pick<VideoItem,"id"|"title">, start?: number, source = this.containerEl?.ownerDocument): void {
      if (source?.defaultView?.closed) throw new Error(t("openVideoError"));
      const modal = new Modal(this.app);
      if (start !== undefined && (!Number.isSafeInteger(start) || start < 0)) start = undefined;
      this.plugin.activePlayer?.close();
      this.plugin.store.activity.record("embed");
      modal.modalEl.addClass("opentube-player");
      modal.titleEl.setText(video.title);
      let dispose: (() => void) | undefined;
    let playerWindow: Window | null | undefined;
    const closeWithWindow = () => modal.close();
      modal.onClose = () => {
        if (this.plugin.activePlayer === modal) this.plugin.activePlayer = undefined;
      playerWindow?.removeEventListener?.("pagehide", closeWithWindow);
        try { dispose?.(); } finally { modal.contentEl.empty(); }
      };
      this.plugin.activePlayer = modal;
      try {
        // Obsidian may target Settings. Route the empty modal before the iframe
        // loads so navigation and message listeners belong to the source window.
        // Never restore a selection from Settings when the player closes.
        if (source && typeof activeDocument !== "undefined" && activeDocument !== source) {
          modal.shouldRestoreSelection = false;
        }
        modal.open();
        if (source && modal.containerEl && modal.containerEl.ownerDocument !== source) {
          source.body.appendChild(modal.containerEl);
          source.defaultView?.focus();
        }
        dispose = this.mountPlayer(modal, video, start);
        playerWindow = modal.contentEl.ownerDocument?.defaultView;
        playerWindow?.addEventListener?.("pagehide", closeWithWindow);
      } catch (error) {
        modal.close();
        if (this.plugin.activePlayer === modal) modal.onClose();
        throw error;
      }
  }

  private mountPlayer(modal: Modal, video: Pick<VideoItem,"id"|"title">, start?: number): () => void {
      const win =
        (modal.contentEl as { ownerDocument?: Document } | undefined)?.ownerDocument?.defaultView ??
        this.containerEl?.ownerDocument?.defaultView;
      const ipad = isIpadEnvironment(win);
      if (ipad) {
        modal.modalEl.addClass("is-ipad");
        const banner = modal.contentEl.createDiv({ cls: "ot-ipad-beta-banner" });
        banner.createSpan({ cls: "ot-ipad-beta-badge", text: t("ipadBetaLabel") });
        banner.createSpan({ text: t("ipadBetaPlayerNote") });
      }
      const playback=modal.contentEl.createDiv({cls:"ot-playback-body"});
      const embedSrc =
        "https://www.youtube-nocookie.com/embed/" +
        encodeURIComponent(video.id) +
        "?enablejsapi=1" +
        (start !== undefined ? "&start="+start : "") +
        (ipad ? "&playsinline=1" : "");
      const frame = playback.createEl("iframe", {attr:{
        src:embedSrc,
        title:video.title, allow:"encrypted-media; picture-in-picture; fullscreen",
        referrerpolicy:"strict-origin-when-cross-origin", allowfullscreen:""
      }});
      let refreshTranscriptPanel: (() => void) | undefined;
      let showCue: ((seconds?:number)=>void)|undefined;
      let generation=0;
      const refreshBody=async()=>{
        const token=++generation;
        try {
          const raw=await this.plugin.noteService.savedBody(video.id,this.plugin.store.getSettings(),this.plugin.store.getVideo(video.id));
          if (token!==generation || !saved.isConnected) return;
          saved.textContent=raw;
          saved.hidden=!raw;
        } catch {
          if (token===generation) {saved.hidden=false;saved.textContent=t("readError");}
        }
      };
      const dispose = captureControls(playback,frame,video.id,
        entry => this.noteForLink(video,entry,false),this.plugin.drafts,modal.scope,this.plugin.store.getSettings().captureKey,
        () => this.plugin.noteService.savedMoments(video.id,this.plugin.store.getSettings(),this.plugin.store.getVideo(video.id)),
        (seek,onNoteSaved) => {
          refreshTranscriptPanel = playerTranscript(modal.contentEl,this.plugin,video,seek,fn=>{showCue=fn;},start,onNoteSaved);
        },
        entry => this.checkVideoEntry(video.id, entry),seconds=>showCue?.(seconds),()=>void refreshBody());
      const saved=playback.createDiv({cls:"ot-saved-body",attr:{role:"region","aria-label":t("savedBody"),tabindex:"0"}});
      saved.hidden=true;
      playback.createEl("p", {text:t("blocked")});
      playback.createEl("button",{text:t("browser")}).addEventListener("click", () => {
        modal.close();
        if (start === undefined) void this.openVideoOnYouTube(video);
        else void this.openVideoOnYouTube(video, start);
      });
      playback.createEl("button",{text:t("closePlayer")}).onclick = () => modal.close();
      void refreshBody();
      void this.recordOpen(video.id);
      this.plugin.maybeAutoDownloadCaptionsOnOpen?.(video, () => refreshTranscriptPanel?.());
      return dispose;
  }

  private async recordOpen(id: string): Promise<void> {
    try {
      if (this.plugin.store.getVideo(id)) await this.plugin.store.recordVideoOpened(id);
    } catch {
      new Notice(t("openTimeError"));
    }
  }

  private openVideoOnYouTube(video: Pick<VideoItem,"id"|"title">, start?: number): void {
    // Keep window.open in the click handler even when a vault save is slow.
    const win = this.rootEl?.ownerDocument.defaultView ?? this.containerEl?.ownerDocument.defaultView;
    const time = start !== undefined && Number.isSafeInteger(start) && start >= 0 ? start : null;
    try {
      if (!win) throw Error();
      win.open(jump(video.id,time), "_blank", "noopener,noreferrer");
    } catch {
      new Notice(t("openVideoError"));
      return;
    }
    this.plugin.store.activity.record("browser");
    void this.recordOpen(video.id);
    this.plugin.maybeAutoDownloadCaptionsOnOpen?.(video);
  }

  private async openNoteSafely(video: VideoItem): Promise<void> {
    try { await this.createOrOpenVideoNote(video); }
    catch (error) { new Notice(error instanceof Error ? error.message : String(error)); }
  }

  private async createOrOpenVideoNote(
    video: VideoItem,
    personalNotes = "",
    open = true,
  ): Promise<void> {
    const channel = this.plugin.store.getChannel(video.channelId);
    const colPaths = channel ? this.plugin.store.getChannelCollectionPaths(channel.id) : [];
    const settings = this.plugin.store.getSettings();

    const result = await this.plugin.noteService.createOrUpdateVideoNote(
      video,
      channel,
      colPaths,
      settings,
      personalNotes,
    );
    // The Markdown write succeeded. Don't invite a second append if follow-up actions fail.
    try { await this.plugin.store.linkVideoNote(video.id, result.path); }
    catch { new Notice(t("notePath") + result.path + t("linkFailed")); return; }
    new Notice(
      result.created
        ? formatMessage("createdNote",{path:result.path})
        : personalNotes ? t("appendedNote") : t("propertiesUpdated"),
    );

    if (!open) return;
    const file = this.app.vault.getAbstractFileByPath(result.path);
    if (file instanceof TFile) {
      try { await openNote(this.app.workspace,file); }
      catch { new Notice(t("notePath") + result.path + t("tabFailed")); }
    }
  }

  private async saveToOpenMarks(video: VideoItem): Promise<void> {
    const channel = this.plugin.store.getChannel(video.channelId);
    const colPaths = channel ? this.plugin.store.getChannelCollectionPaths(channel.id) : [];
    try {
      await this.saveBookmark(video, colPaths);
    } catch (error) {
      new Notice(t("bookmarkError") + (error instanceof Error ? error.message : String(error)));
    }
  }

  private async saveBookmark(video: VideoItem, colPath: string | readonly string[]): Promise<void> {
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
      if (bookmark instanceof TFile) await openNote(this.app.workspace,bookmark);
    }
  }

  private async refreshSingleChannel(channelId: string): Promise<void> {
    const res = await this.plugin.refreshService.refreshChannel(channelId);
    if (res.ok) {
      new Notice(
        formatMessage("refreshDone",{channel:res.channelTitle,count:res.newVideosCount}) + historySummary([res]),
      );
    } else {
      new Notice(
        formatMessage("refreshError",{channel:res.channelTitle,error:res.error ?? ""}) + (res.fromCacheFallback ? t("cached") : ""),
      );
    }
  }

  private async refreshAllChannels(failedOnly = false): Promise<void> {
    const summary = await this.plugin.refreshService.refreshAll({ failedOnly });
    if (summary.totalChannels === 0) {
      new Notice(t("nothingRefresh"));
      return;
    }
    new Notice(
      formatMessage("refreshReport",{count:summary.newVideosTotal,done:summary.succeeded,total:summary.totalChannels}) + historySummary(summary.results),
    );
  }
}
