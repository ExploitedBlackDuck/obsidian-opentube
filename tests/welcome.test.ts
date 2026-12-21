import { it } from "node:test";
import { expect } from "expect";
import { fn } from "jest-mock";
import { OpenTubeDashboardView } from "../src/ui/dashboardView";
import { AddChannelModal, ImportExportModal } from "../src/ui/modals";
import { buildDemoLibraryData } from "../src/demo/demoData";
import type OpenTubePlugin from "../src/main";
import type { WorkspaceLeaf } from "obsidian";

it("wires the welcome buttons and replaces them after a subscription import", async () => {
  const data = { ...buildDemoLibraryData(), channels: {}, videos: {} };
  data.settings.loadRemoteThumbnails = false;
  const updateSettings = fn(async (change: {loadRemoteThumbnails:boolean}) => {
    Object.assign(data.settings, change);
  });
  const refresh = fn(async () => ({ totalChannels: 1, succeeded: 1, newVideosTotal: 0, results: [{historyAdded:0}] }));
  const plugin = {
    store: { updateSettings, getData: () => data, getSettings: () => data.settings },
    refreshService: { getRuntimeState: () => ({ activeChannelIds: new Set() }), refreshAll: refresh },
  };
  const view = new OpenTubeDashboardView({} as WorkspaceLeaf, plugin as unknown as OpenTubePlugin);
  const messages: string[] = [];
  const actions = new Map<string, () => void>();
  const area: Record<string, unknown> = {
    empty: () => actions.clear(),
    createDiv: (opts?: {text?:string}) => { if(opts?.text) messages.push(opts.text); return area; },
    createSpan: () => area,
    querySelector: () => null,
    addClass() {},
    createEl: (_tag: string, opts?: { text?: string }): typeof area => {
      if(opts?.text) messages.push(opts.text);
      return area;
    },
    addEventListener: (_event: string, fn: () => void) => actions.set(messages[messages.length - 1], fn),
  };
  const render = view as unknown as { contentElArea: typeof area; renderVideoList(): void };
  render.contentElArea = area;
  const add = fn();
  const load = fn();
  Object.assign(AddChannelModal.prototype, { open: add });
  Object.assign(ImportExportModal.prototype, { open: load });
  try {
    render.renderVideoList();
    expect(messages.join(" ")).toMatch(/this vault.*1:23/s);
    expect(actions.has("Paste video link")).toBe(true);
    expect(messages).toContain("Play in Obsidian");
    expect(messages).toContain("Save note");
    expect(updateSettings).not.toHaveBeenCalled();
    await actions.get("Off")!();
    expect(updateSettings).toHaveBeenCalledWith({loadRemoteThumbnails:true});
    render.renderVideoList();
    await actions.get("On")!();
    expect(updateSettings).toHaveBeenLastCalledWith({loadRemoteThumbnails:false});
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
