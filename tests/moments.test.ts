import {it} from "node:test";
import {expect} from "expect";
import {parseMoments} from "../src/services/moments";
import {MemoryVaultAdapter,NoteService,timestampNote} from "../src/services/noteService";
import {DEFAULT_SETTINGS} from "../src/types/models";
import {buildDemoLibraryData} from "../src/demo/demoData";

const id="dSysVid0001";
const header='---\nvideo_id: "' + id + '"\n---\n';
it("orders matching moments, keeps separate thoughts and ignores unrelated links and code",()=>{
  const item=timestampNote(id,"1:22","first");
  const note=[header,item,timestampNote(id,"0:12",""),timestampNote(id,"1:22","second"),
    item.replace("82s","45s"),item.replace("youtube.com","example.com"),item.replace(id,"dSysVid0002"),
    "~~~",item,"~~~"].join("\n");
  expect(parseMoments(note.replace(/\n/g,"\r\n"),id)).toEqual([
    {seconds:12,label:""},{seconds:82,label:"first"},{seconds:82,label:"second"}]);
  expect(()=>parseMoments(note,"dSysVid0002")).toThrow("match");
  expect(()=>parseMoments(note.replace("video_id:", "video_id: other\nvideo_id:"),id)).toThrow("match");
});
it("reads a standalone note after subscribing and leaves an absent note alone",async()=>{
  const vault=new MemoryVaultAdapter();
  const service=new NoteService(vault);
  const video=buildDemoLibraryData().videos[id];
  expect(await service.savedMoments(id,DEFAULT_SETTINGS)).toEqual([]);
  const path=await service.saveDirectNote(id,"Test",DEFAULT_SETTINGS,timestampNote(id,"1:02:03","later"));
  const before=await vault.read(path);
  expect(await service.savedMoments(id,DEFAULT_SETTINGS,video)).toEqual([{seconds:3723,label:"later"}]);
  expect(await vault.read(path)).toBe(before);
});
it("skips the vault write on a second sync with unchanged properties",async()=>{
  const vault=new MemoryVaultAdapter(), service=new NoteService(vault);
  const video=buildDemoLibraryData().videos[id];
  const sync=()=>service.createOrUpdateVideoNote(video,undefined,"",DEFAULT_SETTINGS);
  await sync();
  vault.process=async()=>{throw Error("unexpected write");};
  await sync();
});

import {momentPanel} from "../src/ui/momentPanel";
it("reads only on expansion, ignores late results and seeks from a paged list",async()=>{
  const buttons=new Map<string,{onclick?:()=>void}>();
  const list={
    setText(){buttons.clear();},empty(){buttons.clear();},
    createEl(_tag:string,{text}:{text:string}){
      const button={remove(){buttons.delete(text);}};
      buttons.set(text,button as {onclick?:()=>void});
      return button;
    }
  };
  const panel={open:false,isConnected:true,ontoggle:()=>{},createDiv:()=>list,createEl:()=>({setText(){}})};
  const root={createEl:()=>panel} as unknown as HTMLElement;
  let reads=0,position=-1;
  let finish!:(rows:{seconds:number;label:string}[])=>void;
  const refresh=momentPanel(root,()=> {
    if (++reads===1) return new Promise(resolve=>{finish=resolve;});
    return Promise.resolve(Array.from({length:41},(_,seconds)=>({seconds,label:"Point"})));
  },time=>{position=time;});
  refresh();
  expect(reads).toBe(0);
  panel.open=true;
  panel.ontoggle();
  refresh();
  await Promise.resolve();
  finish([]);
  await Promise.resolve();
  expect(buttons.size).toBe(41);
  buttons.get("Show more moments")!.onclick!();
  buttons.get("0:40 · Point")!.onclick!();
  expect(position).toBe(40);
});
