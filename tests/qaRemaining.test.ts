import {it} from "node:test";
import assert from "node:assert/strict";
import {MemoryVaultAdapter,NoteService,timestampNote} from "../src/services/noteService";
import {DEFAULT_SETTINGS} from "../src/types/models";
import {VideoDrafts} from "../src/services/drafts";
import {captureControls} from "../src/ui/capture";
import {TranscriptModal} from "../src/ui/transcriptModal";
const id="OTsynth0001";
for(const type of ['"youtube-video"',"'youtube-video'"])it("preserves "+type+" after a restart",async()=>{
 const v=new MemoryVaultAdapter(),settings={...DEFAULT_SETTINGS,titleOnly:true};
 const original=await new NoteService(v).saveDirectNote(id,'Lecture',settings,timestampNote(id,'1:23','first'));
 await v.modify(original,(await v.read(original)).replace('type: youtube-video','type: '+type))
 const service=new NoteService(v)
 assert.equal(await service.saveDirectNote(id,'Changed title',DEFAULT_SETTINGS,'second'),original)
 assert.match(await service.savedBody(id,DEFAULT_SETTINGS),/first[\s\S]*second/)
 assert.equal(v.files.size,1)
})
it('updates the player after saving a transcript quote',async()=>{
 const vault=new MemoryVaultAdapter()
 let updates=0
 const ctx={plugin:{store:{getVideo:()=>undefined,getSettings:()=>DEFAULT_SETTINGS},noteService:new NoteService(vault)},player:{onNoteSaved(){updates++}}}
 await (TranscriptModal.prototype as any).videoNote.call(ctx,{id,title:"QA"},"> note")
 assert.equal(vault.files.size,1)
 assert.equal(updates,1)
})
it("restores the cue and updates on seek",()=>{
 const drafts=new VideoDrafts()
 drafts.set(id,"1:23","draft")
 let position:number|undefined,seek!:(n:number)=>void,receive!:(e:any)=>void
 const win={performance:{now:()=>2000},setInterval:()=>1,clearInterval(){},addEventListener(k:string,f:any){if(k==='message')receive=f},removeEventListener(){}}
 const source={postMessage(){}}
 const frame={ownerDocument:{defaultView:win},contentWindow:source,addEventListener(){},removeEventListener(){}}
 const root={createDiv(){return this},createEl(){return {value:"",focus(){}}}}
 const dispose=captureControls(root as any,frame as any,id,async()=>{},drafts,undefined,undefined,undefined,fn=>seek=fn,undefined,t=>position=t)
 assert.equal(position,83)
 receive({source,origin:"https://www.youtube-nocookie.com",data:JSON.stringify({event:"infoDelivery",info:{currentTime:89}})})
 seek(98)
 assert.equal(position,98)
 dispose()
})
