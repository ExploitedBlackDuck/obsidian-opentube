import { describe, it } from "node:test";
import { expect } from "expect";
import { DashboardController } from "../src/ui/dashboardController";
import { buildDemoLibraryData } from "../src/demo/demoData";
import { queryVideos } from "../src/services/queryService";
import { WatchStatus } from "../src/types/models";

describe("DashboardController & Keyboard Navigation", () => {
  it("supports j/k arrow navigation, status shortcuts, watch later, view toggle, and open-without-marking-watched", () => {
    const data = buildDemoLibraryData();
    const controller = new DashboardController({ sidebarSection: "unwatched" });
    const visible = queryVideos(data, controller.toVideoQuery());
    controller.ensureValidSelection(visible);

    const opened: string[] = [];
    const statusChanges: Array<{ id: string; status: WatchStatus }> = [];
    const watchLaterToggled: string[] = [];
    const notesTriggered: string[] = [];
    const openMarksTriggered: string[] = [];
    let searchFocused = false;
    let refreshed = false;

    const handlers = {
      onOpenSelected: (v: { id: string }) => opened.push(v.id),
      onSetStatus: (v: { id: string }, status: WatchStatus) =>
        statusChanges.push({ id: v.id, status }),
      onToggleWatchLater: (v: { id: string }) => watchLaterToggled.push(v.id),
      onCreateOrOpenNote: (v: { id: string }) => notesTriggered.push(v.id),
      onSaveToOpenMarks: (v: { id: string }) => openMarksTriggered.push(v.id),
      onToggleViewMode: () => {},
      onFocusSearch: () => {
        searchFocused = true;
      },
      onRefresh: () => {
        refreshed = true;
      },
      onSelectionChanged: () => {},
    };

    expect(controller.state.selectedVideoId).toBe(visible[0].id);

    // Move down with 'j'
    expect(controller.handleKeyDown("j", {}, visible, handlers)).toBe(true);
    expect(controller.state.selectedVideoId).toBe(visible[1].id);

    // Move up with ArrowUp
    expect(controller.handleKeyDown("ArrowUp", {}, visible, handlers)).toBe(true);
    expect(controller.state.selectedVideoId).toBe(visible[0].id);

    // Open with Enter -> triggers open ONLY, zero status change!
    expect(controller.handleKeyDown("Enter", {}, visible, handlers)).toBe(true);
    expect(opened).toEqual([visible[0].id]);
    expect(statusChanges).toHaveLength(0);

    // Mark watched with 'w'
    expect(controller.handleKeyDown("w", {}, visible, handlers)).toBe(true);
    expect(statusChanges).toEqual([{ id: visible[0].id, status: "watched" }]);

    // Toggle Watch Later with 'l'
    expect(controller.handleKeyDown("l", {}, visible, handlers)).toBe(true);
    expect(watchLaterToggled).toEqual([visible[0].id]);

    // Note ('n') and OpenMarks ('b')
    expect(controller.handleKeyDown("n", {}, visible, handlers)).toBe(true);
    expect(controller.handleKeyDown("b", {}, visible, handlers)).toBe(true);
    expect(notesTriggered).toEqual([visible[0].id]);
    expect(openMarksTriggered).toEqual([visible[0].id]);

    // Toggle layout ('v'), focus search ('/'), refresh ('r')
    expect(controller.state.viewMode).toBe("grid");
    expect(controller.handleKeyDown("v", {}, visible, handlers)).toBe(true);
    expect(controller.state.viewMode).toBe("list");
    expect(controller.handleKeyDown("/", {}, visible, handlers)).toBe(true);
    expect(searchFocused).toBe(true);
    expect(controller.handleKeyDown("r", {}, visible, handlers)).toBe(true);
    expect(refreshed).toBe(true);

    // Typing inside input box does not fire navigation shortcuts
    expect(
      controller.handleKeyDown("w", { isInputFocused: true }, visible, handlers),
    ).toBe(false);
    expect(statusChanges).toHaveLength(1);
  });
});

describe("Dashboard empty states", () => {
  it("distinguishes first use, imported subscriptions and active refresh", () => {
    const c = new DashboardController();
    expect(c.emptyState(false, false, false)).toBe("welcome");
    expect(c.emptyState(true, false, false)).toBe("fetch");
    expect(c.emptyState(true, false, true)).toBe("refreshing");
  });

  it("clears filters while retaining channel, sort order and layout", () => {
    const c = new DashboardController({ viewMode: "list", sortOrder: "oldest" });
    c.selectChannel("example");
    Object.assign(c.state, { search: "missing", dateRange: "7d", status: "new" });
    expect(c.emptyState(true, true, false)).toBe("filtered");
    c.clearFilters();
    expect(c.state).toMatchObject({ channelId: "example", search: "", status: "all",
      dateRange: "all", sortOrder: "oldest", viewMode: "list" });
    expect(c.emptyState(true, true, false)).toBe("scope");
  });

  it("keeps saved videos browsable after subscription removal", () => {
    const c = new DashboardController();
    for (const section of ["unwatched", "watch_later", "watched"] as const) {
      c.selectSidebarSection(section);
      expect(c.emptyState(false, true, false)).toBe(section);
      c.selectSidebarSection("all");
      expect(queryVideos(buildDemoLibraryData(), c.toVideoQuery()).length).toBeGreaterThan(0);
    }
  });
});

it("opens a library shortcut outside stale filters while retaining layout", () => {
  const c = new DashboardController({ channelId:"old", search:"none", dateRange:"7d", viewMode:"list" });
  const data = buildDemoLibraryData();
  c.openShortcut("watching");
  expect(queryVideos(data,c.toVideoQuery())).toHaveLength(Object.values(data.videos).filter(v => v.watchStatus==="watching").length);
  expect(c.state).toMatchObject({channelId:null,search:"",dateRange:"all",viewMode:"list"});
});
