import {it} from "node:test";
import assert from "node:assert/strict";
import {buildDemoLibraryData} from "../src/demo/demoData";
import {MemoryStorageAdapter, OpenTubeStore} from "../src/storage/store";
import {bookmarkPath,matchesBookmark,movedBookmark} from "../src/services/bookmarkFiles";

const id = "dSysVid0003";
const url = "https://www.youtube.com/watch?v="+id;
const file = "OpenMarks/test.md";
const fields = {type:"bookmark",url,source:"youtube",video_id:id};

it("tracks file and folder moves without matching similar names or URL references", () => {
  assert.equal(movedBookmark(file,file,"New.md"),"New.md");
  assert.equal(movedBookmark(file,"OpenMarks","New"),"New/test.md");
  assert.equal(movedBookmark(file,"Open"),file);
  assert.equal(movedBookmark(file,"OpenMarks"),null);
  assert.equal(movedBookmark(file,file,".trash/test.md"),null);
  assert.equal(movedBookmark(url,"OpenMarks"),url);
  assert.equal(bookmarkPath("../private.md"),false);
});

it("requires bookmark metadata for this video and a recognized folder before trashing",()=>{
  const valid=(path:string, fm:unknown)=>matchesBookmark(path,"OpenMarks",id,fm);
  assert.ok(valid(file,fields));
  assert.ok(valid("_openmarks/bookmarks/example.md",{type:"bookmark",url,id:"123"}));
  assert.ok(!valid("OpenMarks-copy/test.md",fields));
  assert.ok(!valid(file,{url}));
  assert.ok(!valid(file,{...fields,url:"https://youtu.be/abcdefghijk"}));
  assert.ok(!valid(file,{...fields,video_id:"abcdefghijk"}));
  assert.ok(!valid(file,{...fields,type:"video"}));
});

it("persists bookmark removal after restart without changing notes, queue or other bookmarks",async()=>{
  const adapter = new MemoryStorageAdapter(buildDemoLibraryData());
  const store = new OpenTubeStore(adapter);
  await store.load();
  await store.markSavedToOpenMarks(id,file);
  await store.markSavedToOpenMarks("dSysVid0001",url);
  const before = structuredClone(store.getVideo(id)!);
  await store.reconcileBookmarks(ref => movedBookmark(ref,"OpenMarks","Renamed"));
  assert.equal(store.getVideo(id)?.openMarksRef,"Renamed/test.md");
  await store.reconcileBookmarks(ref => movedBookmark(ref,"Renamed"));
  const reload = new OpenTubeStore(adapter);
  await reload.load();
  delete before.openMarksRef;
  before.savedToOpenMarks=false;
  assert.deepEqual(JSON.parse(JSON.stringify(reload.getVideo(id))),JSON.parse(JSON.stringify(before)));
  assert.equal(reload.getVideo("dSysVid0001")?.openMarksRef,url);
  await reload.markSavedToOpenMarks(id,file);
  assert.equal(reload.getVideo(id)?.savedToOpenMarks,true);
});

it("persists a linked note rename and folder move without touching bookmarks",async()=>{
  const adapter = new MemoryStorageAdapter(buildDemoLibraryData());
  const store = new OpenTubeStore(adapter);
  await store.load();
  await store.markSavedToOpenMarks(id,file);
  await store.linkVideoNote(id,"Videos/One.md");
  await store.relocateVideoNotes(ref => movedBookmark(ref,"Videos/One.md","Videos/Two.md"));
  await store.relocateVideoNotes(ref => movedBookmark(ref,"Videos","Study"));
  const reopened = new OpenTubeStore(adapter);
  await reopened.load();
  assert.equal(reopened.getVideo(id)?.notePath,"Study/Two.md");
  assert.equal(reopened.getVideo(id)?.openMarksRef,file);
});
