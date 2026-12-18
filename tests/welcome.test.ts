import { it } from "node:test";
import { expect } from "expect";
import { fn } from "jest-mock";
import { OpenTubeDashboardView } from "../src/ui/dashboardView";
import { AddChannelModal, ImportExportModal } from "../src/ui/modals";
import { buildDemoLibraryData } from "../src/demo/demoData";
import type OpenTubePlugin from "../src/main";
import type { WorkspaceLeaf } from "obsidian";

it("wires the welcome buttons and replaces them after a subscription import", () => {
  const data = { ...buildDemoLibraryData(), channels: {}, videos: {} };
  const refresh = fn(async () => ({ totalChannels: 1, succeeded: 1, newVideosTotal: 0, results: [{historyAdded:0}] }));
  const plugin = {
    store: { getData: () => data, getSettings: () => data.settings },
    refreshService: { getRuntimeState: () => ({ activeChannelIds: new Set() }), refreshAll: refresh },
  };
  const view = new OpenTubeDashboardView({} as WorkspaceLeaf, plugin as unknown as OpenTubePlugin);
  const actions = new Map<string, () => void>();
  const area = {
    empty: () => actions.clear(),
    createDiv: () => area,
    createEl: (_tag: string, opts: { text: string }) => ({
      addClass() {},
      addEventListener: (_event: string, fn: () => void) => actions.set(opts.text, fn),
    }),
  };
  const render = view as unknown as { contentElArea: typeof area; renderVideoList(): void };
  render.contentElArea = area;
  const add = fn();
  const load = fn();
  Object.assign(AddChannelModal.prototype, { open: add });
  Object.assign(ImportExportModal.prototype, { open: load });
  try {
    render.renderVideoList();
    actions.get("Add channel")!();
    actions.get("Import library")!();
    expect(add).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    data.channels = buildDemoLibraryData().channels;
    render.renderVideoList();
    expect([...actions.keys()]).toEqual(["Refresh all"]);
    actions.get("Refresh all")!();
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    Reflect.deleteProperty(AddChannelModal.prototype, "open");
    Reflect.deleteProperty(ImportExportModal.prototype, "open");
  }
});
