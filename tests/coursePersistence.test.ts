import { it } from "node:test";
import assert from "node:assert/strict";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { exportLibraryJson, importLibraryJson } from "../src/storage/importExport";
import { courseProgress } from "../src/services/courses";
import { Recovery } from "../src/storage/recovery";

const id="PL"+"a".repeat(32), second="PL"+"b".repeat(32);
const lesson = (n:number) => ({id:String(n).padStart(11,"0"),title:"Lesson "+n});
const first=lesson(1).id;
const original={id,title:"Calculus",entries:[lesson(1),lesson(2),lesson(1),{id:null,title:"Unavailable"}]};
it("shares notes and progress but preserves course order, reimports and backup round trips",async()=>{
  const adapter=new MemoryStorageAdapter();
  let store=new OpenTubeStore(adapter);
  await store.load();
  await store.importCourse(original);
  await store.linkVideoNote(first,"Lectures/Week 1.md");
  await store.setVideoStatus(first,"watched");
  await store.importCourse({...original,id:second});
  const update={...original,entries:[lesson(3),lesson(2)]};
  await store.importCourse(update);
  await store.importCourse(update);
  store=new OpenTubeStore(adapter);
  await store.load();
  assert.equal(store.listCourses().length,2);
  assert.equal(store.listVideos().length,3);
  assert.deepEqual(store.listCourses()[0].entries.map(e=>e.id),[lesson(3).id,lesson(2).id]);
  const restored=new OpenTubeStore(new MemoryStorageAdapter());
  await restored.load();
  await importLibraryJson(restored,exportLibraryJson(store.getData()));
  assert.deepEqual(restored.listCourses(),store.listCourses());
  assert.equal(restored.getVideo(first)?.notePath,"Lectures/Week 1.md");
  const progress=courseProgress(restored.listCourses()[1],video=>restored.getVideo(video)?.watchStatus==="watched");
  assert.equal(progress.next,lesson(2).id);
  assert.equal(progress.done,2);
  assert.equal(progress.total,3);
});
it("protects enrolled videos during cleanup and adopts real uploader metadata on refresh",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  await store.importCourse(original);
  await store.setVideoStatus(first,"watched");
  await store.updateSettings({retentionDays:30});
  assert.equal(store.cleanupCandidates(Date.now()+366*86400000).length,0);
  const channelId="UC"+"c".repeat(22);
  await store.addChannel({id:channelId,title:"Lecturer"});
  await store.mergeFeedEntries(channelId,[{videoId:first,channelId,channelTitle:"Lecturer",title:"Introduction",
    url:"https://www.youtube.com/watch?v="+first,description:"",publishedAt:"2020-01-01T00:00:00Z"}],new Date().toISOString());
  assert.equal(store.getVideo(first)?.channelId,channelId);
  await store.removeChannel(channelId,true);
  assert.equal(store.getVideo(first)?.watchStatus,"watched");
});
it("does not mutate the library if a course checkpoint fails",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter(),new Recovery({
    stat:async()=>null,write:async()=>{throw Error("disk full");},read:async()=>""},"test"));
  await store.load();
  await assert.rejects(store.importCourse(original),/Backup failed/);
  assert.equal(store.listVideos().length,0);
  assert.equal(store.listCourses().length,0);
});

it("keeps student properties and never labels an import date as a publication date",async()=>{
  const {buildManagedFrontmatterLines,mergeNoteFrontmatterPreservingBody,buildInitialVideoNoteBody}=await import("../src/services/noteService");
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  await store.importCourse(original);
  const video=store.getVideo(first)!;
  const fields=buildManagedFrontmatterLines(video,"");
  const note="---\ncourse: My own seminar\n---\nMy original notes";
  const update=mergeNoteFrontmatterPreservingBody(note,fields);
  assert.equal(mergeNoteFrontmatterPreservingBody(update,fields),update);
  assert.match(update,/^course: My own seminar$/m);
  assert.match(update,/My original notes$/);
  assert.doesNotMatch(update,/^published(_at)?:/m);
  assert.match(buildInitialVideoNoteBody(video,store.getSettings()),/Imported/);
});
