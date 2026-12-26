import {
  DateRangeFilter,
  SidebarSection,
  SortOrder,
  StatusFilter,
  VideoItem,
  VideoQuery,
  ViewMode,
  WatchStatus,
} from "../types/models";

export interface DashboardFilterState {
  format: NonNullable<VideoQuery["format"]>;
  sidebarSection: SidebarSection;
  channelId: string | null;
  collectionId: string | null;
  status: StatusFilter;
  dateRange: DateRangeFilter;
  search: string;
  sortOrder: SortOrder;
  viewMode: ViewMode;
  selectedVideoId: string | null;
  visibleLimit: number;
}

export interface KeyboardActionHandlers {
  onOpenSelected(video: VideoItem): void;
  onSetStatus(video: VideoItem, status: WatchStatus): void;
  onToggleWatchLater(video: VideoItem): void;
  onCreateOrOpenNote(video: VideoItem): void;
  onSaveToOpenMarks(video: VideoItem): void;
  onToggleViewMode(): void;
  onFocusSearch(): void;
  onRefresh(): void;
  onSelectionChanged(video: VideoItem | null): void;
}

export class DashboardController {
  state: DashboardFilterState;

  constructor(defaults?: Partial<DashboardFilterState>) {
    this.state = {
      format: defaults?.format ?? "all",
      sidebarSection: defaults?.sidebarSection ?? "unwatched",
      channelId: defaults?.channelId ?? null,
      collectionId: defaults?.collectionId ?? null,
      status: defaults?.status ?? "all",
      dateRange: defaults?.dateRange ?? "all",
      search: defaults?.search ?? "",
      sortOrder: defaults?.sortOrder ?? "newest",
      viewMode: defaults?.viewMode ?? "grid",
      selectedVideoId: defaults?.selectedVideoId ?? null,
      visibleLimit: defaults?.visibleLimit ?? 120,
    };
  }

  emptyState(hasChannels: boolean, hasVideos: boolean, refreshing: boolean) {
    const s = this.state;
    if (!hasChannels && !hasVideos) return "welcome";
    if (!hasVideos) return refreshing ? "refreshing" : "fetch";
    if (s.format !== "all" || s.search.trim() || s.status !== "all" || s.dateRange !== "all") return "filtered";
    if (s.channelId || s.collectionId) return "scope";
    return s.sidebarSection;
  }

  openShortcut(status: "new" | "watching" | "watch_later" | "hidden" | "all"): void {
    this.clearFilters();
    this.selectSidebarSection("all");
    this.state.status = status;
  }

  clearFilters(): void {
    this.state.format = "all";
    this.state.search = "";
    this.state.status = "all";
    this.state.dateRange = "all";
    this.state.visibleLimit = 120;
  }

  toVideoQuery(): VideoQuery {
    return {
      format: this.state.format,
      sidebarSection: this.state.sidebarSection,
      channelId: this.state.channelId,
      collectionId: this.state.collectionId,
      includeNestedCollections: true,
      status: this.state.status,
      dateRange: this.state.dateRange,
      search: this.state.search,
      sortOrder: this.state.sortOrder,
    };
  }

  selectSidebarSection(section: SidebarSection): void {
    this.state.sidebarSection = section;
    this.state.channelId = null;
    this.state.collectionId = null;
    this.state.status = "all";
    this.state.visibleLimit = 120;
  }

  selectChannel(channelId: string): void {
    this.state.sidebarSection = "all";
    this.state.channelId = channelId;
    this.state.collectionId = null;
    this.state.visibleLimit = 120;
  }

  selectCollection(collectionId: string): void {
    this.state.sidebarSection = "all";
    this.state.collectionId = collectionId;
    this.state.channelId = null;
    this.state.visibleLimit = 120;
  }

  ensureValidSelection(visibleVideos: VideoItem[]): VideoItem | null {
    if (visibleVideos.length === 0) {
      this.state.selectedVideoId = null;
      return null;
    }
    const existing = visibleVideos.find((v) => v.id === this.state.selectedVideoId);
    if (existing) return existing;
    this.state.selectedVideoId = visibleVideos[0].id;
    return visibleVideos[0];
  }

  moveSelection(visibleVideos: VideoItem[], delta: number): VideoItem | null {
    if (visibleVideos.length === 0) {
      this.state.selectedVideoId = null;
      return null;
    }
    const currentIndex = visibleVideos.findIndex(
      (v) => v.id === this.state.selectedVideoId,
    );
    const nextIndex =
      currentIndex === -1
        ? delta >= 0
          ? 0
          : visibleVideos.length - 1
        : Math.max(0, Math.min(visibleVideos.length - 1, currentIndex + delta));

    const nextVideo = visibleVideos[nextIndex];
    this.state.selectedVideoId = nextVideo.id;
    return nextVideo;
  }

  /**
   * Processes dashboard keyboard shortcuts.
   * Returns true if the event was handled.
   */
  handleKeyDown(
    key: string,
    opts: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; isInputFocused?: boolean },
    visibleVideos: VideoItem[],
    handlers: KeyboardActionHandlers,
  ): boolean {
    if (opts.ctrlKey || opts.metaKey || opts.altKey) return false;
    if (opts.isInputFocused) {
      if (key === "Escape") {
        this.state.search = "";
        return true;
      }
      return false;
    }

    const lower = key.toLowerCase();

    if (key === "/" ) {
      handlers.onFocusSearch();
      return true;
    }

    if (lower === "v") {
      this.state.viewMode = this.state.viewMode === "grid" ? "list" : "grid";
      handlers.onToggleViewMode();
      return true;
    }

    if (lower === "r") {
      handlers.onRefresh();
      return true;
    }

    if (key === "ArrowDown" || lower === "j") {
      const next = this.moveSelection(visibleVideos, 1);
      handlers.onSelectionChanged(next);
      return true;
    }

    if (key === "ArrowUp" || lower === "k") {
      const prev = this.moveSelection(visibleVideos, -1);
      handlers.onSelectionChanged(prev);
      return true;
    }

    const selected = this.ensureValidSelection(visibleVideos);
    if (!selected) return false;

    if (key === "Enter" || lower === "o") {
      // Opens video externally — NEVER marks watched!
      handlers.onOpenSelected(selected);
      return true;
    }

    if (lower === "w") {
      const nextStatus: WatchStatus =
        selected.watchStatus === "watched" ? "unwatched" : "watched";
      handlers.onSetStatus(selected, nextStatus);
      return true;
    }

    if (lower === "p") {
      const nextStatus: WatchStatus =
        selected.watchStatus === "watching" ? "unwatched" : "watching";
      handlers.onSetStatus(selected, nextStatus);
      return true;
    }

    if (lower === "u") {
      handlers.onSetStatus(selected, "unwatched");
      return true;
    }

    if (lower === "l") {
      handlers.onToggleWatchLater(selected);
      return true;
    }

    if (lower === "n") {
      handlers.onCreateOrOpenNote(selected);
      return true;
    }

    if (lower === "b") {
      handlers.onSaveToOpenMarks(selected);
      return true;
    }

    return false;
  }
}
