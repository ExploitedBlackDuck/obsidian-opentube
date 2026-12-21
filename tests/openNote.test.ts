import { it } from "node:test";
import { expect } from "expect";
import { fn } from "jest-mock";
import type { TFile, Workspace } from "obsidian";
import { openNote } from "../src/ui/openNote";

function fixture(paths:string[]) {
  const leaves=paths.map(file=>({getContainer:()=>({}),getViewState:()=>({state:{file}})}));
  const openFile=fn(async (_file:TFile)=>{});
  const workspace={
    getLeavesOfType:()=>leaves, getLeaf:fn(()=>({openFile})),
    revealLeaf:fn(), setActiveLeaf:fn()
  };
  const file={path:"Videos/Example.md"} as TFile;
  return {workspace,leaves,openFile,file,open:()=>openNote(workspace as unknown as Workspace,file)};
}
it("focuses the exact vault path without reopening the editor",async()=>{
  const {workspace,leaves,open}=fixture(["Elsewhere/Example.md","Videos/Example.md"]);
  await open();
  expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[1]);
  expect(workspace.setActiveLeaf).toHaveBeenCalledWith(leaves[1],{focus:true});
  expect(workspace.getLeaf).not.toHaveBeenCalled();
});
it("opens one new tab for concurrent clicks and allows retry after failure",async()=>{
  const {openFile,file,open}=fixture(["Elsewhere/Example.md"]);
  openFile.mockRejectedValueOnce(Error("Busy"));
  await expect(open()).rejects.toThrow("Busy");
  await Promise.all([open(),open()]);
  expect(openFile).toHaveBeenCalledTimes(2);
  expect(openFile).toHaveBeenCalledWith(file);
});

it("prefers the current editor, then a sibling pane over a hidden tab or pop-out",async()=>{
  const path="Videos/Example.md";
  const {workspace,leaves,open}=fixture([path,path,path]);
  const main={}, other={}, dashboardGroup={};
  const dashboard={getContainer:()=>main,parent:dashboardGroup};
  Object.assign(leaves[0],{getContainer:()=>other,parent:{}});
  Object.assign(leaves[1],dashboard);
  Object.assign(leaves[2],{getContainer:()=>main,parent:{}});
  const recent=fn<()=>object>(()=>dashboard);
  Object.assign(workspace,{getMostRecentLeaf:recent});
  await open();
  expect(workspace.revealLeaf.mock.calls[0][0]).toBe(leaves[2]);
  recent.mockReturnValue(leaves[1]);
  await open();
  expect(workspace.revealLeaf.mock.calls[1][0]).toBe(leaves[1]);
  recent.mockReturnValue({getContainer:()=>other,parent:{}});
  await open();
  expect(workspace.revealLeaf.mock.calls[2][0]).toBe(leaves[0]);
  expect(workspace.getLeaf).not.toHaveBeenCalled();
});

it("focuses a pop-out without loading the file again or resetting editor state",async()=>{
  const {leaves,open,workspace}=fixture(["Videos/Example.md"]);
  const win={closed:false,focus:fn()};
  Object.assign(leaves[0],{getContainer:()=>({doc:{hasFocus:()=>false},win})});
  await open();
  expect(win.focus).toHaveBeenCalledTimes(1);
  expect(workspace.getLeaf).not.toHaveBeenCalled();
});
it("doesn't take focus from a tab that navigated during reveal",async()=>{
  const {leaves,open,workspace}=fixture(["Videos/Example.md"]);
  workspace.revealLeaf.mockImplementation(()=>{leaves[0].getViewState=()=>({state:{file:"Other.md"}});});
  await expect(open()).rejects.toThrow("tab changed");
  expect(workspace.setActiveLeaf).not.toHaveBeenCalled();
});

it("loads a restored note before revealing its tab and coalesces concurrent requests",async()=>{
  const {leaves,open,workspace}=fixture(["Videos/Example.md"]);
  const load=fn(async()=>{Object.assign(leaves[0],{isDeferred:false});});
  Object.assign(leaves[0],{isDeferred:true,loadIfDeferred:load});
  workspace.revealLeaf.mockImplementation(()=>{expect(load).toHaveBeenCalledTimes(1);});
  await Promise.all([open(),open()]);
  expect(workspace.setActiveLeaf).toHaveBeenCalledTimes(1);
  expect(workspace.getLeaf).not.toHaveBeenCalled();
});
it("stops if the user navigates while a background tab loads",async()=>{
  const {leaves,open,workspace}=fixture(["Videos/Example.md"]);
  Object.assign(leaves[0],{isDeferred:true,loadIfDeferred:async()=>{
    leaves[0].getViewState=()=>({state:{file:"Other.md"}});
  }});
  await expect(open()).rejects.toThrow("tab changed");
  expect(workspace.revealLeaf).not.toHaveBeenCalled();
  expect(workspace.setActiveLeaf).not.toHaveBeenCalled();
});
