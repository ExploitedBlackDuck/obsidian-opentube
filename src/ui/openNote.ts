import type { TFile, Workspace } from "obsidian";

const opening = new WeakMap<Workspace, Map<string,Promise<void>>>();

// Coalesce concurrent clicks while Obsidian is still loading the first tab.
export function openNote(workspace: Workspace, file: TFile): Promise<void> {
  const path = file.path;
  const jobs = opening.get(workspace) ?? new Map<string,Promise<void>>();
  opening.set(workspace,jobs);
  const active = jobs.get(path);
  if (active) return active;
  const job = Promise.resolve().then(async () => {
    // View state also works for a deferred tab and doesn't reload its editor.
    const matches = workspace.getLeavesOfType("markdown")
      .filter(leaf => leaf.getViewState().state?.file === path);
    let existing = matches[0];
    // When the same file is open twice, prefer the current editor, then
    // another pane in the same window, then a tab in another window.
    if (matches.length>1) {
      const recent=workspace.getMostRecentLeaf();
      if (recent) {
        const container=recent.getContainer();
        existing=matches.includes(recent) ? recent :
          matches.find(leaf=>leaf.getContainer()===container && leaf.parent!==recent.parent) ??
          matches.find(leaf=>leaf.getContainer()===container) ?? existing;
      }
    }
    if (existing) {
      // Load a restored background tab before revealing it. During the
      // DeferredView handoff the serialized file can briefly be absent.
      if (existing.isDeferred) {
        await existing.loadIfDeferred();
        if (existing.getViewState().state?.file !== path) throw Error("The note tab changed. Try again.");
      }
      await workspace.revealLeaf(existing);
      // A tab can navigate while Obsidian is revealing a deferred view.
      if (existing.getViewState().state?.file !== path) throw Error("The note tab changed. Try again.");
      const target=existing.getContainer();
      if (target.doc && !target.doc.hasFocus() && !target.win.closed) target.win.focus();
      workspace.setActiveLeaf(existing,{focus:true});
    } else {
      await workspace.getLeaf("tab").openFile(file);
    }
  }).finally(() => jobs.delete(path));
  jobs.set(path,job);
  return job;
}
