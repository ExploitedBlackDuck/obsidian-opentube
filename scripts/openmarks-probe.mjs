import {BookmarkStore} from 'openmarks-storage';
import {TFile} from 'obsidian';
import {openMarksAdapter,OpenMarksBridge} from '../src/services/openMarksBridge';
import {buildDemoLibraryData} from '../src/demo/demoData';
import {DEFAULT_SETTINGS} from '../src/types/models';
import assert from 'node:assert/strict';
const files=new Map();
const vault={getAbstractFileByPath:p=>files.get(p),createFolder:async()=>{},create:async(p,body)=>{const f=new TFile(p);f.body=body;files.set(p,f);return f},cachedRead:async f=>f.body};
const store=new BookmarkStore({vault},"Unsorted");
const bridge=new OpenMarksBridge({},()=>openMarksAdapter({store}));
(async()=>{
const video=buildDemoLibraryData().videos.dOptVid0001;
const save=()=>bridge.saveVideo(video,"Lab/Video",DEFAULT_SETTINGS);
const r=await save();
assert.equal(r.status,"saved");
const second = await save();
assert.equal(second.status,"duplicate");
assert.equal(second.ref,r.ref);
assert.equal(files.size,1);
assert.equal(store.all()[0].collection,"Lab/Video");
console.log(r.ref,"OpenMarks storage round trip passed");
})()
