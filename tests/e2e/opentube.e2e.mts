import { expect } from "expect";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { browser, $, $$ } from "@wdio/globals";

const manifest = JSON.parse(fs.readFileSync(new URL("../../manifest.json", import.meta.url), "utf8"));
const minimum = process.env.npm_lifecycle_event === "test:e2e:minimum";
const publicBaseline = process.env.npm_lifecycle_event === "test:e2e:public";
const screenshotsDir = path.resolve("release", "screenshots");

// WebDriver can only select DOM items. Use Obsidian's DOM menu for this
// synchronous click, then immediately restore native menu behavior.
async function openCardMenu(videoId: string) {
  await browser.executeObsidian(({ obsidian }, id: string) => {
    const button = document.querySelector<HTMLButtonElement>(
      `.opentube-video[data-video-id="${CSS.escape(id)}"] .ot-more`
    );
    if (!button) throw Error("Missing video menu");
    const proto = obsidian.Menu.prototype;
    const show = proto.showAtPosition;
    try {
      proto.showAtPosition = function(position, doc) {
        this.setUseNativeMenu(false);
        return show.call(this, position, doc);
      };
      button.click();
    } finally {
      proto.showAtPosition = show;
    }
  }, videoId);
}

async function checkThumbnailPrivacy() {
  const toggle = await $('.ot-thumbnail-compact button[role="switch"]');
  await toggle.waitForDisplayed();
  expect(await toggle.getAttribute("aria-checked")).toBe("false");
  expect((await $$(".opentube-video .opentube-thumb-wrap img")).length).toBe(0);
}

describe("OpenTube Obsidian Desktop E2E UI Suite", () => {
  before(async () => {
    fs.mkdirSync(screenshotsDir, { recursive: true });
    const workspace = await $(".workspace");
    await workspace.waitForDisplayed({ timeout: 25000 });
    const actual = await browser.executeObsidian(({ obsidian }) => obsidian.apiVersion);
    const target = minimum ? manifest.minAppVersion : publicBaseline ? "1.7.4" : await browser.getObsidianVersion();
    console.log("Desktop QA", process.platform, "Obsidian", actual, "target", target,
      "installer", await browser.getObsidianInstallerVersion());
    expect(actual).toBe(target);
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
            manifest: { version: string };
            store?: { listChannels(): unknown[]; listVideos(): unknown[]; listCollections(): unknown[] };
            activateDashboardView?: () => Promise<void>;
          }>;
        };
      }).plugins;
      const ot = plugins.plugins["opentube"];
      return {
        enabled: plugins.enabledPlugins.has("opentube"),
        loaded: Boolean(ot),
        version: ot?.manifest.version,
        channels: ot?.store?.listChannels().length ?? 0,
        videos: ot?.store?.listVideos().length ?? 0,
        collections: ot?.store?.listCollections().length ?? 0,
      };
    });

    expect(pluginState.enabled).toBe(true);
    expect(pluginState.loaded).toBe(true);
    expect(pluginState.version).toBe(manifest.version);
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
    await checkThumbnailPrivacy();

    await browser.saveScreenshot(path.join(screenshotsDir, "01-dashboard-dark-grid.png"));
  });

  it("previews 1,465 HTTP Takeout rows from a local CSV without changing subscriptions", async () => {
    const folder = fs.mkdtempSync(path.join(tmpdir(), "OpenTube QA "));
    const file = path.join(folder, "subscriptions.csv");
    const rows = Array.from({length: 1465}, (_, i) => {
      const id = "UC" + String(i).padStart(22, "0");
      return `${id},http://www.youtube.com/channel/${id},"Küche, ${i}"`;
    });
    const channelCount = () => browser.executeObsidian(({ app }) => {
      const plugins = (app as unknown as {
        plugins: {plugins: Record<string, {store: {listChannels(): unknown[]}}>};
      }).plugins.plugins;
      return plugins.opentube.store.listChannels().length;
    });
    try {
      fs.writeFileSync(file, "\uFEFFChannel Id,Channel Url,Channel Title\r\n" + rows.join("\r\n"));
      const before = await channelCount();
      await browser.executeObsidianCommand("opentube:import-export-library");
      const picker = await $('.opentube-modal input[type="file"][accept*=".csv"]');
      await picker.waitForExist();
      await picker.setValue(file);
      const area = await $(".opentube-import-textarea");
      await browser.waitUntil(async () => await area.isEnabled() && (await area.getValue()).includes("Küche, 1464"));
      await $("button=Preview import").click();
      const status = await $(".opentube-modal .opentube-modal-status");
      await browser.waitUntil(async () => (await status.getText()).includes("1465 new · 0 duplicates · 0 invalid"));
      expect(await status.getText()).toContain("Küche, 0");
      await browser.keys("Escape");
      await picker.waitForExist({reverse: true});
      expect(await channelCount()).toBe(before);
    } finally {
      fs.rmSync(folder, {recursive: true, force: true});
    }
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
    await checkThumbnailPrivacy();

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
    await browser.waitUntil(async () => await searchInput.getValue() === "" &&
      (await $$(".opentube-video.is-list")).length === 11,
      {timeoutMsg: "Escape should restore all 11 videos before switching layouts"});
    const gridProbe = () => browser.execute(() => {
      const button = document.querySelector<HTMLButtonElement>(".opentube-mode-toggle button");
      if (!button) return "missing grid control";
      const rect = button.getBoundingClientRect();
      const parents = [];
      for (let el: HTMLElement | null = button; el; el = el.parentElement) {
        parents.push([el.className, getComputedStyle(el).display, el.offsetWidth, el.offsetHeight]);
      }
      return {
        parents, active: document.activeElement?.className,
        views: Array.from(document.querySelectorAll(".workspace-leaf")).map(el =>
          [el.className, el.clientWidth, el.querySelector(".workspace-leaf-content")?.getAttribute("data-type")]),
        position: rect.toJSON(), viewport: [innerWidth, innerHeight], disabled: button.disabled,
        layers: document.elementsFromPoint(rect.x + rect.width/2,rect.y + rect.height/2)
          .slice(0,6).map(el => el.tagName + "." + el.getAttribute("class")),
      };
    });
    try {
      await browser.waitUntil(async () => browser.execute(() =>
        document.activeElement?.classList.contains("opentube-dashboard") === true
      ), {timeout: 5000, timeoutMsg: "Escape should return focus to the dashboard"});
      await gridToggle.waitForClickable({timeout: 5000});
      await gridToggle.click();
    } catch (error) {
      console.log("Grid control diagnostics", JSON.stringify(await gridProbe()));
      throw error;
    }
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

    // Mark first unwatched video as Watched via the card menu
    const card = await $(`.opentube-video[data-video-id="${firstVideoId}"]`);
    expect((await card.$$(".opentube-video-actions button")).length).toBe(4);
    await openCardMenu(firstVideoId!);
    const markWatchedBtn = await $(".menu-item-title*=Mark Watched");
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
    await openCardMenu((await nextCard.getAttribute("data-video-id"))!);
    const infoBtn = await $(".menu-item-title*=Video details");
    await infoBtn.click();

    const modal = await $(".opentube-modal");
    await modal.waitForDisplayed({ timeout: 5000 });
    expect(await modal.$(".ot-video-notes").isDisplayed()).toBe(true);
    expect(await modal.$(".opentube-modal-meta").isDisplayed()).toBe(false);
    await modal.$(".ot-metadata summary").click();
    expect(await modal.$(".opentube-modal-meta").isDisplayed()).toBe(true);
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

    // Both 1.7 desktop runs check Markdown without requiring the Bases core plugin.
    if (minimum || publicBaseline) return;

    // Open OpenTube Videos.base to verify Obsidian Bases parses and renders it with ZERO errors
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getAbstractFileByPath("OpenTube/OpenTube Videos.base");
      if (file) {
        await app.workspace.getLeaf("tab").openFile(file as never);
      }
    });
    await browser.waitUntil(async () => browser.executeObsidian(({ app }) =>
      app.workspace.getActiveFile()?.path === "OpenTube/OpenTube Videos.base" &&
      Boolean(document.querySelector(".workspace-leaf.mod-active .view-content")?.textContent?.includes(
        "Obsidian Bases Schema Patterns for Research Libraries"
      ))), { timeoutMsg: "The demo Base did not open and display the expected video" });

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

    let settingsHandle = mainHandle;
    await browser.waitUntil(async () => {
      for (const handle of await browser.getWindowHandles()) {
        await browser.switchToWindow(handle);
        if (await $(".opentube-settings").isDisplayed()) {
          settingsHandle = handle;
          return true;
        }
      }
      return false;
    }, { timeoutMsg: "OpenTube settings did not appear in the main window or a popout" });

    const settingsPane = await $(".opentube-settings");
    await settingsPane.waitForDisplayed({ timeout: 10000 });

    const settingsText = await settingsPane.getText();
    expect(settingsText).toContain("Load remote thumbnails");
    expect(settingsText).toContain("Advanced settings");
    expect(settingsText).not.toContain("100–10,000 ms");
    const advanced = await $(".opentube-settings summary").isExisting()
      ? await $(".opentube-settings summary")
      : await $(".opentube-settings").$('.//*[normalize-space(text())="Advanced settings"]');
    await advanced.click();
    await browser.waitUntil(async () => (await $("body").getText()).includes("100–10,000 ms"));
    const advancedText = await $("body").getText();
    expect(advancedText).toContain("Privacy and network requests");
    expect(advancedText).toContain("OpenMarks integration");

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
    await $("body.theme-light .opentube-dashboard").waitForDisplayed();

    await browser.saveScreenshot(path.join(screenshotsDir, "05-dashboard-light-grid.png"));
  });
});
