import { it } from "node:test";
import assert from "node:assert/strict";
import { runCourseCaptions } from "../src/services/courseCaptions";
import { TranscriptError } from "../src/services/transcriptError";
import { MemoryVaultAdapter } from "../src/services/noteService";
import { pathFor,searchTranscripts } from "../src/services/transcripts";
import {YtDlpCaptionDownloader,type YtDlpRuntimeAdapter} from "../src/services/ytDlpCaptions";
const lessons=Array.from({length:250},(_,i)=>({id:"Lecture"+String(i).padStart(4,"0"),title:"Lesson "+i}));
const noop=()=>{};
it("covers the whole course sequentially and skips missing and repeat IDs",async()=>{
 let running=false;
 const result=await runCourseCaptions([...lessons,lessons[1],{id:null,title:"removed"},{id:"?",title:"bad"}],async(id)=>{
  assert.equal(running,false); running=true; await Promise.resolve(); running=false;
  if(id===lessons[2].id) throw new TranscriptError("trNoCaptions");
  return {status:id===lessons[0].id?"exists":"downloaded"};
 },new AbortController().signal,noop,0);
 assert.deepEqual(result,{total:253,downloaded:248,existing:1,unavailable:1,skipped:3,failed:0,cancelled:false});
});
it("stops on throttling, sign-in and device permission changes",async()=>{
 for(const code of ["trRateLimit","trSignIn","trPermission","trMissingTool"] as const){
  let calls=0;
  const r=await runCourseCaptions(lessons,async()=>{calls++;throw new TranscriptError(code)},new AbortController().signal,noop,0);
  assert.equal(calls,1);assert.equal(r.reason?.code,code);
 }
});
it("cancels before starting another lesson",async()=>{
 const c=new AbortController();
 const r=await runCourseCaptions(lessons,async()=>({status:"downloaded"}),c.signal,()=>c.abort());
 assert.equal(r.downloaded,1);assert.ok(r.cancelled);
});
it("saves searchable timed Markdown, preserves edits, and never repeats requests for existing files",async()=>{
 const vault=new MemoryVaultAdapter();
 let calls=0, name="";
 const adapter:YtDlpRuntimeAdapter={
  isDesktop:()=>true, verifyExecutable:async()=>{},
  createTempWorkspace:async()=>({dir:"/tmp",listVttFiles:async()=>[name],clearVttFiles:async()=>{},cleanup:async()=>{},readVttUtf8:async()=>"WEBVTT\n\n00:01:23.000 --> 00:01:25.000\nSample lecture\n"}),
  runProcess:async p=>{calls++;name=p.args.at(-1)!.slice(-11)+".en.vtt";return {exitCode:0,stderr:"",stdout:""}}
 };
 const dl=new YtDlpCaptionDownloader(()=>vault,()=>({permitted:true,autoDownloadOnOpen:true,executablePath:"/bin/yt-dlp",language:"en"}),{adapter});
 const run=()=>runCourseCaptions(lessons.slice(0,2),(id,title,signal)=>dl.download(id,title,{signal}),new AbortController().signal,noop,0);
 assert.equal((await run()).downloaded,2);
 assert.equal((await searchTranscripts(vault,"sample lecture")).total,2);
 const path=pathFor(lessons[0].id);
 assert.match(await vault.read(path),/1:23/);
 await vault.modify(path,await vault.read(path)+"\nMy own comment\n");
 assert.equal((await searchTranscripts(vault,"sample lecture")).total,2);
 assert.equal((await searchTranscripts(vault,"own comment")).total,0);
 await vault.modify(path,"User edits");
 assert.equal((await run()).existing,2);assert.equal(calls,2);assert.equal(await vault.read(path),"User edits");
});
