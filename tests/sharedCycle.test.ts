import {it} from "node:test";
import {expect} from "expect";
import {DraftRecovery} from "../src/storage/draftRecovery";
import {VideoDrafts} from "../src/services/drafts";
import {videoId} from "../src/services/transcripts";

it("keeps standalone link drafts with the video across restarts and isolates beta channels",async()=>{
  const data=new Map<string,unknown>();
  const store={loadLocalStorage:(key:string)=>data.get(key),saveLocalStorage:(key:string,value:unknown)=>data.set(key,value)};
  function start(plugin:string){
    const drafts=new VideoDrafts();
    drafts.connect(new DraftRecovery(store,message=>{throw Error(message);},plugin));
    return drafts;
  }
  const id=videoId("https://youtu.be/abcDEF12345?t=73");
  const other=videoId("https://www.youtube.com/watch?v=abcDEF12345&list=PL123");
  expect(id).toBe(other);
  const mobile="opentube-ipad-beta", desktop="opentube";
  const a=start(desktop);
  a.set(id,"1:13","Lecture");
  expect(data.size).toBe(0);
  expect(a.setRecovery(true)).toBe(true);
  const b=start(mobile);
  expect(b.get(other).text).toBe("");
  b.setRecovery(true);
  b.set(other,"0:32","Tablet");
  expect(start(desktop).get(other)).toEqual({time:"1:13",text:"Lecture"});
  const c=start(mobile);
  expect(c.get(id)).toEqual({time:"0:32",text:"Tablet"});
  await c.save(id,async entry=>{expect(entry).toContain("32s");});
  expect(start(mobile).get(id).text).toBe("");
  expect(start(desktop).get(id).text).toBe("Lecture");
});

import OpenTubePlugin from "../src/main";
import {OpenTubeDashboardView} from "../src/ui/dashboardView";

it("opens paste on the revealed dashboard without creating a second tab",async()=>{
  const calls:string[]=[];
  const view=Object.create(OpenTubeDashboardView.prototype) as OpenTubeDashboardView;
  view.pasteVideo=()=>{calls.push("paste");};
  const workspace={getLeavesOfType:()=>[{view}],revealLeaf:async()=>{calls.push("reveal");}};
  const plugin={app:{workspace}} as unknown as OpenTubePlugin;
  await OpenTubePlugin.prototype.activateDashboardView.call(plugin,true);
  expect(calls).toEqual(["reveal","paste"]);
});

import {NoteService,MemoryVaultAdapter,timestampNote} from "../src/services/noteService";
import {DEFAULT_SETTINGS} from "../src/types/models";
it("checks complete draft lines in the matching note and excludes metadata",async()=>{
  const vault=new MemoryVaultAdapter(), notes=new NoteService(vault);
  const id="abcDEF12345", entry=timestampNote(id,"1:23","Test case\nsecond line");
  const check=(text:string)=>notes.hasDraftEntry(id,text,DEFAULT_SETTINGS);
  const path=await notes.saveDirectNote(id,"Title",DEFAULT_SETTINGS,entry);
  expect(await check(entry)).toBe(true);
  expect(await check(entry.slice(0,-3))).toBe(false);
  expect(await check("type: youtube-video")).toBe(false);
  await vault.process(path,s=>s.replace("video_id:","video_id: other\nvideo_id:"));
  await expect(check(entry)).rejects.toThrow("match");
});

it("reveals a new or reused dashboard before playing a lecture and rejects an invalid leaf", async () => {
  const events:string[]=[];
  const review={id:"M7lc1UVf-VE",title:"Week one",start:83};
  const view=Object.assign(Object.create(OpenTubeDashboardView.prototype),{
    playEmbedded(video:typeof review, start:number) {
      expect(video).toEqual(review);
      events.push("play "+start);
    }
  });
  const leaf={view:undefined as unknown,async setViewState(state:{type:string,active:boolean}){
    expect(state).toEqual({type:"opentube-clipper-beta-dashboard-view",active:true});
    events.push("create");
    leaf.view=view;
  }};
  const workspace={
    getLeavesOfType:()=>leaf.view?[leaf]:[],
    getLeaf:(kind:string)=>{events.push(kind);return leaf;},
    revealLeaf:async(target:unknown)=>{expect(target).toBe(leaf);events.push("reveal");}
  };
  const run=()=>OpenTubePlugin.prototype.activateDashboardView.call(
    {app:{workspace}} as unknown as OpenTubePlugin,false,review);
  await run();
  await run();
  expect(events).toEqual(["tab","create","reveal","play 83","reveal","play 83"]);
  leaf.view={};
  await expect(run()).rejects.toThrow(/open that video/i);
});
