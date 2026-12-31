import { it } from "node:test";
import assert from "node:assert/strict";
import { fetchCourseSource } from "../src/network/courseSource";
import { Activity } from "../src/network/activity";

const id = "PL" + "q".repeat(32);
const url = "https://www.youtube.com/playlist?list=" + id;
function page(totalResults:number, offset:number) {
  return {pageInfo:{totalResults},nextPageToken:offset+50<totalResults ? String(offset+50) : undefined,
    items:Array.from({length:Math.min(50,totalResults-offset)},(_,i)=>({
      snippet:{playlistId:id,position:offset+i,title:"Lesson "+(offset+i),
        resourceId:{videoId:String((offset+i)%50).padStart(11,"0")}},
      status:{privacyStatus:offset+i===1 ? "private":"public"}}))};
}
for(const size of [15,16,101]) it("previews "+size+" course entries in order with repeats and private slots",async()=>{
  const controller = new AbortController();
  const activity = new Activity();
  let calls=0;
  const preview = await fetchCourseSource(url,"synthetic-test",controller.signal,async(input,options)=>{
    const target = new URL(String(input));
    assert.equal(target.origin,"https://www.googleapis.com");
    assert.equal(target.searchParams.get("playlistId"),id);
    assert.equal(target.searchParams.get("pageToken"),calls ? String(50*calls) : null);
    assert.equal(target.href.includes("synthetic-test"),false);
    assert.equal(new Headers(options?.headers).get("X-Goog-Api-Key"),"synthetic-test");
    assert.equal(options?.credentials,"omit");
    assert.equal(options?.cache,"no-store");
    assert.equal(options?.redirect,"error");
    return Response.json(page(size,50*calls++));
  },activity);
  assert.equal(calls,Math.ceil(size/50));
  assert.equal(activity.rows().find(row=>row.label.includes("Data API"))?.count,calls);
  assert.equal(JSON.stringify(preview).includes("synthetic-test"),false);
  assert.equal(preview.entries.length,size);
  assert.equal(preview.entries[1].id,null);
  assert.equal(preview.entries[size-1].title,"Lesson "+(size-1));
  if(size===101) assert.equal(preview.entries[0].id,preview.entries[100].id);
});
it("rejects a failed, truncated, reordered, looping, changed or cancelled import",async()=>{
  for(const fault of ["failure","truncated","reordered","loop","changed","cancel","foreign"]){
    const controller=new AbortController();
    let calls=0;
    await assert.rejects(fetchCourseSource(url,"test",controller.signal,async()=>{
      const result=page(101,50*calls++);
      if(calls===2){
        if(fault==="failure") return new Response(null,{status:503});
        if(fault==="truncated") delete result.nextPageToken;
        if(fault==="reordered") result.items[0].snippet.position=0;
        if(fault==="loop") result.nextPageToken="50";
        if(fault==="changed") result.pageInfo.totalResults=102;
        if(fault==="cancel") controller.abort();
        if(fault==="foreign") result.items[0].snippet.playlistId="PL"+"b".repeat(32);
      }
      return Response.json(result);
    }));
    assert.equal(calls,2);
  }
});
it("never makes a request for invalid sources, a missing key or pre-cancelled import",async()=>{
  let calls=0;
  for(const [input,key] of [[url,""],[url.replace("youtube.com","example.com"),"test"],[url+"&list="+id,"test"],[url,"test"]]){
    const controller=new AbortController();
    if(input===url && key) controller.abort();
    await assert.rejects(fetchCourseSource(input,key,controller.signal,async()=>{calls++;return Response.json({});}));
  }
  assert.equal(calls,0);
});
it("rejects invalid counts and overlarge pages without returning any preview",async()=>{
  for (const count of [0,-1,1.5,5001,NaN]) {
    const fixture=page(1,0);
    fixture.pageInfo.totalResults=count;
    await assert.rejects(fetchCourseSource(url,"test",new AbortController().signal,async()=>Response.json(fixture)));
  }
  const fixture=page(51,0);
  fixture.items.push(...page(51,50).items);
  await assert.rejects(fetchCourseSource(url,"test",new AbortController().signal,async()=>Response.json(fixture)));
});
it("preserves explicit public and unlisted IDs over unavailable titles and rejects playable items missing a valid videoId",async()=>{
  const preview = await fetchCourseSource(url,"test",new AbortController().signal,async()=>Response.json({
    pageInfo:{totalResults:4},
    items:[
      {snippet:{playlistId:id,position:0,title:"Deleted video",resourceId:{videoId:"11111111111"}},status:{privacyStatus:"public"}},
      {snippet:{playlistId:id,position:1,title:"[Private video]",resourceId:{videoId:"22222222222"}},status:{privacyStatus:"unlisted"}},
      {snippet:{playlistId:id,position:2,title:"Deleted video",resourceId:{videoId:"33333333333"}},status:{privacyStatus:"privacyStatusUnspecified"}},
      {snippet:{playlistId:id,position:3,title:"Hidden",resourceId:{videoId:"44444444444"}},status:{privacyStatus:"private"}},
    ],
  }));
  assert.deepEqual(preview.entries,[
    {id:"11111111111",title:"Deleted video",availability:"public"},
    {id:"22222222222",title:"[Private video]",availability:"unlisted"},
    {id:null,title:"Deleted video",availability:"private"},
    {id:null,title:"Hidden",availability:"private"},
  ]);

  await assert.rejects(fetchCourseSource(url,"test",new AbortController().signal,async()=>Response.json({
    pageInfo:{totalResults:1},
    items:[{snippet:{playlistId:id,position:0,title:"Broken public"},status:{privacyStatus:"public"}}],
  })),/incomplete/);
});
