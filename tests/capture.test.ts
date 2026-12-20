import { it } from "node:test";
import { expect } from "expect";
import { playbackTime } from "../src/ui/capture";
it("only accepts current playback from the expected frame and origin",()=>{
  const source = {} as Window;
  const event = {origin:"https://www.youtube-nocookie.com",source,
    data:JSON.stringify({event:"infoDelivery",info:{currentTime:83.92}})} as MessageEvent;
  expect(playbackTime(event,source,"id")).toBe(83);
  expect(playbackTime(event,{} as Window,"id")).toBeUndefined();
  for (const patch of [{origin:"null"},{data:"broken"},{data:'{"event":"infoDelivery","info":{"currentTime":-1}}'},
    {data:'{"event":"infoDelivery","info":{"currentTime":15,"videoData":{"video_id":"other"}}}'}])
    expect(playbackTime({...event,...patch} as MessageEvent,source,"id")).toBeUndefined();
});

import {captureControls} from "../src/ui/capture";
it("captures a moment, rejects stale data, keeps failed drafts and cleans up",async()=>{
  let now=0, disposed=false, fail=true;
  let handler!:(event:MessageEvent)=>void;
  const frameEvents = new Map<string,()=>void>();
  let pending:(()=>void)|undefined;
  const source={};
  const frame={
    ownerDocument:{defaultView:{
      setTimeout(fn:()=>void){pending=fn;return 1;},clearTimeout(){pending=undefined;},
      performance:{now:()=>now},clearInterval(){},addEventListener(_name:string,h:typeof handler){handler=h;},
      removeEventListener(_name:string,h:typeof handler){disposed=h===handler;}
    }},contentWindow:source,
    addEventListener(name:string,fn:()=>void){frameEvents.set(name,fn);},
    removeEventListener(name:string){frameEvents.delete(name);}
  };
  const controls:Record<string,{value:string;textContent?:string;oninput?():void;onclick():Promise<void>;focus():void}>={};
  const root={createDiv(){return this;},createEl(tag:string,options:{text?:string}){
    return controls[options.text??tag]={value:"",textContent:options.text,focus(){},async onclick(){}};
  }};
  const entries:string[]=[];
  let shortcut!:(event:{repeat:boolean})=>boolean;
  const scope={register(mods:string[],key:string,fn:typeof shortcut) {
    expect(mods).toEqual(["Mod","Shift"]);
    expect(key).toBe("Enter");
    shortcut=fn;
  }};
  const dispose=captureControls(root as unknown as HTMLElement,frame as unknown as HTMLIFrameElement,"12345678901",async entry=>{
    if(fail)throw Error("Busy");
    entries.push(entry);
  },undefined,scope as unknown as import("obsidian").Scope);
  Object.assign(controls["Capture time"],{click:()=>controls["Capture time"].onclick()});
  handler({source,origin:"https://www.youtube-nocookie.com",data:'{"event":"infoDelivery","info":{"currentTime":83.7}}'} as MessageEvent);
  expect(shortcut({repeat:true})).toBe(false);
  expect(controls.input.value).toBe("");
  expect(shortcut({repeat:false})).toBe(false);
  expect(entries).toEqual([]);
  expect(controls.input.value).toBe("1:23");
  const deliver=(info:object)=>handler({source,origin:"https://www.youtube-nocookie.com",
    data:JSON.stringify({event:"infoDelivery",info})} as MessageEvent);
  deliver({videoData:{video_id:"22222222222"}});
  deliver({currentTime:90});
  controls.input.value="0:09";
  await controls["Capture time"].onclick();
  expect(controls.input.value).toBe("0:09");
  deliver({videoData:{video_id:"12345678901"},currentTime:120});
  await controls["Capture time"].onclick();
  expect(controls.input.value).toBe("2:00");
  now=5000; controls.input.value="2:40";
  await controls["Capture time"].onclick();
  expect(controls.input.value).toBe("2:40");
  deliver({playerState:2});
  await controls["Capture time"].onclick();
  pending?.();
  expect(controls.input.value).toBe("2:40");
  deliver({playerState:2,currentTime:510.9});
  now+=10000;
  await controls["Capture time"].onclick();
  pending?.();
  expect(controls.input.value).toBe("8:30");
  const grab=controls["Capture time"];
  expect(grab.textContent).toBe("Capture time");
  frameEvents.get("pointerleave")!();
  controls.input.value="0:15";
  await grab.onclick();
  expect(controls.input.value).toBe("0:15");
  deliver({playerState:2,currentTime:12.7});
  now+=500;
  pending?.();
  expect(controls.input.value).toBe("0:12");
  frameEvents.get("blur")!();
  await grab.onclick();
  controls.input.value="0:42";
  controls.input.oninput!();
  expect(pending).toBeUndefined();
  now+=500;
  deliver({playerState:3,currentTime:12.7});
  deliver({currentTime:12.7});
  controls.input.value="0:15";
  await controls["Capture time"].onclick();
  pending?.();
  expect(controls.input.value).toBe("0:15");
  deliver({playerState:2,currentTime:83.1});
  now+=10000;
  await controls["Capture time"].onclick();
  pending?.();
  expect(controls.input.value).toBe("1:23");
  await grab.onclick();
  now+=850;
  deliver({playerState:2,currentTime:815.4});
  now+=100;
  pending?.();
  expect(controls.input.value).toBe("13:35");
  deliver({playerState:1,currentTime:84});
  now+=5000;
  controls.input.value="2:40";
  await controls["Capture time"].onclick();
  expect(controls.input.value).toBe("2:40");
  controls.textarea.value="Watch again";
  await controls["Save note"].onclick();
  expect(controls.textarea.value).toBe("Watch again");
  fail=false;
  await controls["Save note"].onclick();
  expect(entries).toEqual(["- [2:40](https://www.youtube.com/watch?v=12345678901&t=160s) Watch again"]);
  expect(controls.textarea.value).toBe("");
  dispose();
  expect(frameEvents.size).toBe(0);
  expect(disposed).toBe(true);
});

import { registerCapture } from "../src/ui/captureShortcut";
it("supports button-only capture and suppresses held or composing shortcuts",()=>{
  let clicks=0;
  const button={disabled:false,title:"",click:()=>clicks++};
  let handler:((event:Partial<KeyboardEvent>)=>boolean)|undefined;
  const scope={register(mods:string[],key:string,fn:typeof handler){
    expect(mods).toEqual(["Mod","Shift"]);
    expect(key).toBe("Y");
    handler=fn;
  }} as unknown as import("obsidian").Scope;
  registerCapture(scope,button,"off");
  expect(handler).toBeUndefined();
  registerCapture(scope,button,"Y");
  expect(button.title).toContain("Shift + Y");
  handler!({repeat:true});
  handler!({isComposing:true});
  button.disabled=true;
  handler!({});
  button.disabled=false;
  expect(handler!({})).toBe(false);
  expect(clicks).toBe(1);
});

it("keeps keyboard focus during writes without taking it back from another pane",async()=>{
  let active:unknown;
  const doc={get activeElement(){return active;},defaultView:{
    addEventListener(){},removeEventListener(){},clearInterval(){},clearTimeout(){}
  }};
  const frame={ownerDocument:doc,addEventListener(){},removeEventListener(){}};
  const controls=new Map<string,HTMLButtonElement>();
  const root={createDiv(){return this;},createEl(tag:string,options:{text?:string}){
    const node={value:"",focus(){active=this;},click(){void this.onclick();},async onclick(){}};
    controls.set(options.text??tag,node as unknown as HTMLButtonElement);
    return node;
  }};
  let finish!:()=>void;
  let pending!:Promise<void>;
  let writes=0;
  const dispose=captureControls(root as unknown as HTMLElement,frame as unknown as HTMLIFrameElement,
    "12345678901",()=>{writes++;return new Promise<void>(resolve=>{finish=resolve;});});
  const text=controls.get("textarea") as unknown as HTMLTextAreaElement;
  const save=controls.get("Save note")!;
  save.click=()=>{pending=save.onclick!.call(save,{} as PointerEvent) as Promise<void>;};
  const press=(props:Partial<KeyboardEvent>)=>text.onkeydown!({key:"Enter",metaKey:true,preventDefault(){},...props} as KeyboardEvent);
  text.value="first";
  text.focus();
  for (const props of [{repeat:true},{isComposing:true},{shiftKey:true},{altKey:true}]) press(props);
  expect(writes).toBe(0);
  press({});
  expect(active).toBe(text);
  expect(text.readOnly).toBe(true);
  expect(text.disabled).not.toBe(true);
  const other={};
  active=other;
  finish();
  await pending;
  expect(active).toBe(other);
  expect(text.readOnly).toBe(false);
  text.value="second";
  save.focus();
  save.click();
  expect(active).toBe(text);
  finish();
  await pending;
  expect(writes).toBe(2);
  dispose();
});
