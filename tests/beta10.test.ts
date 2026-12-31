import {it} from "node:test";
import assert from "node:assert/strict";
import {MemoryVaultAdapter,NoteService,timestampNote} from "../src/services/noteService";
import {DEFAULT_SETTINGS} from "../src/types/models";
import {buildDemoLibraryData} from "../src/demo/demoData";
const settings={...DEFAULT_SETTINGS,titleOnly:true};
const id="StudyTest01";
it("retains direct notes across restarts, title changes and toggling the setting",async()=>{
  const vault=new MemoryVaultAdapter();
  const path=await new NoteService(vault).saveDirectNote(id,"Study: One",settings,timestampNote(id,"1:23","First\nSecond"));
  assert.equal(path,"OpenTube/Videos/Study One.md");
  const service=new NoteService(vault);
  assert.equal(await service.saveDirectNote(id,"Changed",DEFAULT_SETTINGS,"More"),path);
  assert.match(await service.savedBody(id,settings),/First\n  Second[\s\S]*More/);
  assert.equal((await service.savedMoments(id,settings))[0].seconds,83);
});
it("keeps unrelated files and duplicate titles separate",async()=>{
  const vault=new MemoryVaultAdapter(),service=new NoteService(vault);
  await vault.create("OpenTube/Videos/My Notes.md","Personal");
  for (const title of ["My Notes","my notes","NUL"]) {
    const path=await service.saveDirectNote(id,title,settings);
    assert.ok(path.includes(id));
  }
  assert.equal(await vault.read("OpenTube/Videos/My Notes.md"),"Personal");
  const a=await service.saveDirectNote("StudyTest02","Lesson",settings);
  const b=await service.saveDirectNote("StudyTest03","Lesson",settings);
  assert.notEqual(a,b);
});
it("keeps the same tracked filename after a title change",async()=>{
  const vault=new MemoryVaultAdapter(),service=new NoteService(vault);
  const video={...Object.values(buildDemoLibraryData().videos)[0],title:"Study Session",notePath:undefined};
  const saved=await service.createOrUpdateVideoNote(video,undefined,[],settings,"first");
  assert.equal(saved.path,"OpenTube/Videos/Study Session.md");
  const next=await service.createOrUpdateVideoNote({...video,title:"Later",notePath:saved.path},undefined,[],settings,"second");
  assert.equal(next.path,saved.path);
  assert.match(await vault.read(saved.path),/first[\s\S]*second/);
});
