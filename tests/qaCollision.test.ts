import {MemoryVaultAdapter,NoteService,timestampNote} from "../src/services/noteService";
import {DEFAULT_SETTINGS} from "../src/types/models";
import assert from "node:assert/strict";
import {it} from "node:test";
const cfg={...DEFAULT_SETTINGS,titleOnly:true};
for(const [a,b] of [['Intro','intro'],['Café','Cafe\u0301'],['A:B','A/B'],['a'.repeat(80)+'p','a'.repeat(80)+'q']]) it("separate title collision "+a.slice(0,10),async()=>{
const v=new MemoryVaultAdapter()
const first=await new NoteService(v).saveDirectNote('OTsynth0001',a,cfg,timestampNote('OTsynth0001','2:11','first'))
const second=await new NoteService(v).saveDirectNote('OTsynth0002',b,cfg,'second')
assert.notEqual(first.normalize().toLowerCase(),second.normalize().toLowerCase())
assert.equal(await new NoteService(v).saveDirectNote('OTsynth0001','Renamed',DEFAULT_SETTINGS,'third'),first)
assert.equal((await new NoteService(v).savedMoments('OTsynth0001',DEFAULT_SETTINGS))[0].seconds,131)
assert(!(await v.read(first)).includes('second'))
})
it("preserves unrelated note and avoids partial write",async()=>{
const v=new MemoryVaultAdapter()
await v.create('OpenTube/Videos/YouTube - OTsynth0001.md','personal')
await assert.rejects(new NoteService(v).saveDirectNote('OTsynth0001','title',cfg,'example'))
assert.equal(await v.read('OpenTube/Videos/YouTube - OTsynth0001.md'),'personal')
})
