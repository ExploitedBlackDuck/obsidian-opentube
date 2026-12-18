import { expect } from "expect";
import fs from "node:fs";
import path from "node:path";
import { browser, $, $$ } from "@wdio/globals";

const screenshotsDir = path.resolve("release", "screenshots");

describe("OpenTube Obsidian Desktop E2E UI Suite", () => {
  before(async () => {
    fs.mkdirSync(screenshotsDir, { recursive: true });
    const workspace = await $(".workspace");
    await workspace.waitForDisplayed({ timeout: 25000 });
    // Collapse Obsidian's left file explorer so OpenTube dashboard renders at full multi-column width
    await browser.executeObsidian(({ app }) => {
      const leftSplit = (app.workspace as unknown as { leftSplit?: { collapse(): void } }).leftSplit;
      leftSplit?.collapse();
    });
  });

  it("loads the OpenTube plugin and renders the dashboard with nested collections and New counts", async () => {
    const pluginState = await browser.executeObsidian(({ app }) => {
      const plugins = (app as unknown as {
        plugins: {
          enabledPlugins: Set<string>;
          plugins: Record<string, {
            store?: { listChannels(): unknown[]; listVideos(): unknown[]; listCollections(): unknown[] };
            activateDashboardView?: () => Promise<void>;
          }>;
        };
      }).plugins;
      const ot = plugins.plugins["opentube"];
      return {
        enabled: plugins.enabledPlugins.has("opentube"),
        loaded: Boolean(ot),
        channels: ot?.store?.listChannels().length ?? 0,
        videos: ot?.store?.listVideos().length ?? 0,
        collections: ot?.store?.listCollections().length ?? 0,
      };
    });

    expect(pluginState.enabled).toBe(true);
    expect(pluginState.loaded).toBe(true);
    expect(pluginState.channels).toBe(4);
    expect(pluginState.videos).toBe(11);
    expect(pluginState.collections).toBe(4);

    await browser.executeObsidian(async ({ app }) => {
      const ot = (app as unknown as {
        plugins: { plugins: Record<string, { activateDashboardView?: () => Promise<void> }> };
      }).plugins.plugins["opentube"];
      await ot?.activateDashboardView?.();
    });

    const dashboard = await $(".opentube-dashboard");
    await dashboard.waitForDisplayed({ timeout: 15000 });

    const sidebarText = await $(".opentube-sidebar").getText();
    expect(sidebarText).toContain("Unwatched Queue");
    expect(sidebarText).toContain("Watch Later");
    expect(sidebarText).toContain("Watched History");
    expect(sidebarText).toContain("Engineering");
    expect(sidebarText).toContain("Systems & Compilers");
    expect(sidebarText).toContain("Local-First Software");
    expect(sidebarText).toContain("Northstar Systems Lab (Demo)");

    const gridCards = await $$(".opentube-video.is-grid");
    expect(gridCards.length).toBe(7);

    await browser.saveScreenshot(path.join(screenshotsDir, "01-dashboard-dark-grid.png"));
  });

  it("filters by nested collection, switches to Compact List mode, and searches metadata", async () => {
    const engRow = await $(".opentube-collection-item*=Engineering");
    await engRow.waitForClickable({ timeout: 5000 });
    await engRow.click();

    await browser.waitUntil(async () => {
      const header = await $(".opentube-header-title").getText();
      return header.includes("Engineering");
    });

    const listToggle = await $('button[aria-label="Compact List view"]');
    await listToggle.click();

    const listRows = await $$(".opentube-video.is-list");
    expect(listRows.length).toBe(7);

    await browser.saveScreenshot(path.join(screenshotsDir, "02-dashboard-compact-list.png"));

    const allNav = await $(".opentube-nav-item*=All Videos");
    await allNav.click();

    const searchInput = await $(".opentube-search-input");
    await searchInput.setValue("schlieren");

    await browser.waitUntil(async () => (await $$(".opentube-video")).length === 1);

    const matchTitle = await $(".opentube-video-title").getText();
    expect(matchTitle).toContain("Schlieren Photography");

    // Clear search using real Escape key (tests keyboard Escape handler in search input too!)
    await searchInput.click();
    await browser.keys("Escape");

    const gridToggle = await $('button[aria-label="Thumbnail Grid view"]');
    await gridToggle.click();
    const unwatchedNav = await $(".opentube-nav-item*=Unwatched Queue");
    await unwatchedNav.click();

    await browser.waitUntil(async () => (await $$(".opentube-video.is-grid")).length === 7, {
      timeout: 10000,
    });
  });

  it("updates viewing status via UI controls, preserves status on open, and creates Bases-compatible notes", async () => {
    const cardsBefore = await $$(".opentube-video.is-grid");
    const firstCard = cardsBefore[0];
    const firstVideoId = await firstCard.getAttribute("data-video-id");
    expect(firstVideoId).toBeTruthy();

    // Verify opening a video does NOT mark it watched (calls recordVideoOpened directly without leaving Obsidian)
    const statusAfterOpen = await browser.executeObsidian(async ({ app }, vidId: string) => {
      const ot = (app as unknown as {
        plugins: {
          plugins: Record<string, {
            store: {
              recordVideoOpened(id: string): Promise<{ watchStatus: string; lastOpenedAt?: string }>;
            };
          }>;
        };
      }).plugins.plugins["opentube"];
      const updated = await ot.store.recordVideoOpened(vidId);
      return { status: updated.watchStatus, opened: Boolean(updated.lastOpenedAt) };
    }, firstVideoId!);
    expect(statusAfterOpen.opened).toBe(true);
    expect(statusAfterOpen.status).toBe("new");

    // Mark first unwatched video as Watched via card button
    const markWatchedBtn = await $(`.opentube-video[data-video-id="${firstVideoId}"]`).$('button[aria-label="Mark Watched"]');
    await markWatchedBtn.click();

    await browser.waitUntil(async () => (await $$(".opentube-video.is-grid")).length === 6, {
      timeout: 10000,
    });

    const updatedStatus = await browser.executeObsidian(({ app }, vidId: string) => {
      const ot = (app as unknown as {
        plugins: { plugins: Record<string, { store: { getVideo(id: string): { watchStatus: string } | undefined } }> };
      }).plugins.plugins["opentube"];
      return ot.store.getVideo(vidId)?.watchStatus;
    }, firstVideoId!);
    expect(updatedStatus).toBe("watched");

    // Open Video Detail modal on current first card and verify description renders
    const cardsAfter = await $$(".opentube-video.is-grid");
    const nextCard = cardsAfter[0];
    const infoBtn = await nextCard.$('button[aria-label="Video details"]');
    await infoBtn.click();

    const modal = await $(".opentube-modal");
    await modal.waitForDisplayed({ timeout: 5000 });
    const modalText = await modal.getText();
    expect(modalText).toContain("Viewing Status");
    expect(modalText).toContain("Play with…");

    await browser.keys("Escape");
    await modal.waitForDisplayed({ reverse: true, timeout: 5000 });

    // Create/open a Bases-compatible note via dashboard card action button
    const noteBtn = await nextCard.$(
      'button[aria-label="Create Obsidian note"], button[aria-label="Open / Sync Obsidian note"]',
    );
    await noteBtn.click();

    await browser.waitUntil(
      async () => {
        const activePath = await browser.executeObsidian(({ app }) => {
          return app.workspace.getActiveFile()?.path ?? "";
        });
        return activePath.startsWith("OpenTube/Videos/") && activePath.endsWith(".md");
      },
      { timeout: 10000 },
    );

    // The minimum desktop run checks Markdown without requiring the Bases core plugin.
    if (process.env.npm_lifecycle_event === "test:e2e:minimum") return;

    // Open OpenTube Videos.base to verify Obsidian Bases parses and renders it with ZERO errors
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath("OpenTube/OpenTube Videos.base");
      if (file) {
        await app.workspace.getLeaf("tab").openFile(file as never);
      }
    });
    await browser.pause(1500);

    const activeLeafText = await browser.executeObsidian(() => {
      const active = document.querySelector(".workspace-leaf.mod-active .view-content");
      return active?.textContent ?? "";
    });
    expect(activeLeafText).not.toContain("Unable to parse your base file");
    expect(activeLeafText).toContain("Obsidian Bases Schema Patterns for Research Libraries");

    await browser.saveScreenshot(path.join(screenshotsDir, "03-obsidian-bases.png"));
  });

  it("renders OpenTube Settings tab with privacy disclosures and adapts cleanly to Light mode", async () => {
    const mainHandle = await browser.getWindowHandle();

    // Open Obsidian Settings (in Obsidian 1.15+, Settings may open in a popout window or modal)
    await browser.executeObsidian(({ app }) => {
      const setting = (app as unknown as {
        setting?: { open(): void; openTabById?(id: string): void };
      }).setting;
      setting?.open();
      setting?.openTabById?.("opentube");
    });

    await browser.pause(600);
    const handles = await browser.getWindowHandles();
    const settingsHandle = handles.find((h) => h !== mainHandle) ?? mainHandle;
    if (settingsHandle !== mainHandle) {
      await browser.switchToWindow(settingsHandle);
    }

    const settingsPane = await $(".opentube-settings");
    await settingsPane.waitForDisplayed({ timeout: 10000 });

    const settingsText = await settingsPane.getText();
    expect(settingsText).toContain("Privacy and network requests");
    expect(settingsText).toContain("100–10,000 ms");
    expect(settingsText).toContain("Load remote thumbnails");
    expect(settingsText).toContain("OpenMarks integration");

    await browser.saveScreenshot(path.join(screenshotsDir, "04-settings-dark.png"));

    // Close Settings, switch back to main window, toggle Light mode (Moonstone), and return to Dashboard
    if (settingsHandle !== mainHandle) {
      await browser.switchToWindow(mainHandle);
    }
    await browser.executeObsidian(async ({ app }) => {
      const a = app as unknown as {
        setting?: { close(): void };
        workspace: { leftSplit?: { collapse(): void } };
        vault: { setConfig?(k: string, v: unknown): void };
        plugins: { plugins: Record<string, { activateDashboardView?: () => Promise<void> }> };
      };
      a.setting?.close();
      a.workspace.leftSplit?.collapse();
      a.vault.setConfig?.("theme", "moonstone");
      document.body.classList.remove("theme-dark");
      document.body.classList.add("theme-light");
      await a.plugins.plugins["opentube"]?.activateDashboardView?.();
    });

    const dashboard = await $(".opentube-dashboard");
    await dashboard.waitForDisplayed({ timeout: 10000 });
    await browser.pause(800);

    await browser.saveScreenshot(path.join(screenshotsDir, "05-dashboard-light-grid.png"));
  });
});
