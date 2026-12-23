import { it } from "node:test";
import { expect } from "expect";
import { spyOn } from "jest-mock";
import {MemoryStorageAdapter, OpenTubeStore} from "../src/storage/store";
import {Recovery, BackupFiles} from "../src/storage/recovery";
import {buildDemoLibraryData} from "../src/demo/demoData";
import {importLibraryJson,previewBackup} from "../src/storage/importExport";
import {guidance} from "../src/ui/health";
import {Activity} from "../src/network/activity";
import {ObsidianHttpClient} from "../src/network/httpClient";

async function fixture() {
  let tick=0;
  const files = new Map<string,{data:string,time:number}>();
  const fs: BackupFiles = {
    stat: async path => files.has(path) ? {type:"file",ctime:1,mtime:files.get(path)!.time,size:1} : null,
    write: async (path,data) => {files.set(path,{data,time:++tick});},
    read: async path => files.get(path)!.data,
  };
  const recovery = new Recovery(fs,"local");
  const store = new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()),recovery);
  await store.load();
  const video = store.listVideos()[0];
  return {store,video,fs,recovery};
}

it("rotates three readable pre-change copies and restores a previous status",async()=>{
  const {store,video,recovery}=await fixture();
  const ids=new Set([video.id]);
  for (const state of ["watched","watching","unwatched","watched"] as const) await store.bulkUpdate(ids,state);
  const copies=await recovery.list();
  expect(copies.map(c=>c.time)).toEqual([4,3,2]);
  const raw=await copies[0].read();
  expect(JSON.parse(raw).data.settings).toBeUndefined();
  expect(previewBackup(store,raw).conflicts).toBe(1);
  await importLibraryJson(store,raw,{overwriteExistingStatus:true});
  expect(store.getVideo(video.id)?.watchStatus).toBe("unwatched");
});

it("blocks mutation if recovery storage is full or verification fails",async()=>{
  const {store,fs,video}=await fixture();
  const before=structuredClone(store.getData());
  spyOn(fs,"read").mockResolvedValue("partial");
  await expect(store.bulkUpdate(new Set([video.id]),"watched")).rejects.toThrow("Backup failed");
  spyOn(fs,"write").mockRejectedValue(Error("disk full"));
  await expect(store.removeChannel(video.channelId)).rejects.toThrow("Backup failed");
  await expect(store.mergeImportedData(buildDemoLibraryData())).rejects.toThrow("Backup failed");
  expect(store.getData()).toEqual(before);
});

it("requires review, protects saved items and rechecks eligibility at removal",async()=>{
  const {store,recovery}=await fixture();
  const old="2020-01-01T00:00:00Z";
  const all=store.listVideos();
  for (const v of all) Object.assign(v,{inLatestFeed:false,watchStatus:"watched",statusUpdatedAt:old,
    lastSeenInFeedAt:old,discoveredAt:old,lastOpenedAt:old,watchLater:false,notePath:undefined,savedToOpenMarks:false,openMarksRef:undefined});
  expect(store.cleanupCandidates()).toHaveLength(0);
  await store.updateSettings({retentionDays:90});
  all[0].watchLater=true;
  all[1].notePath="test.md";
  all[2].savedToOpenMarks=true;
  all[3].inLatestFeed=true;
  all[4].watchStatus="watching";
  all[5].lastOpenedAt=new Date().toISOString();
  all[6].statusUpdatedAt=undefined;
  expect(store.cleanupCandidates()).toEqual(all.slice(7));
  const reviewed=new Set(store.cleanupCandidates().map(v=>v.id));
  all[0].watchLater=false;
  all[7].watchLater=true;
  expect(await store.cleanup(reviewed)).toBe(all.length-8);
  expect(store.listVideos()).toEqual(all.slice(0,8));
  expect(previewBackup(store,await (await recovery.list())[0].read()).videos).toBe(all.length-8);
});

it("counts only dispatched requests and retains no URLs in activity",async()=>{
  const activity=new Activity();
  const client=new ObsidianHttpClient({activity,transport:async()=>({status:200,text:"ok"})});
  await client.get("https://www.youtube.com/feeds/videos.xml?channel_id=UCdemoSystemsLab00000001");
  await expect(client.get("https://example.org/private")).rejects.toThrow();
  expect(activity.rows().map(x=>x.count)).toEqual([1,0,0,0,0,0,0]);
  expect(JSON.stringify(activity.rows())).not.toContain("UCdemo");
  activity.clear();
  expect(activity.rows().every(x=>x.count===0)).toBe(true);
});

it("explains feed recovery without requesting credentials",async()=>{
  const {store}=await fixture();
  const ch=store.listChannels()[0];
  expect(guidance({...ch,paused:true})).toContain("Resume");
  expect(guidance({...ch,paused:false,lastError:"HTTP 429"})).toContain("Wait");
  expect(guidance({...ch,paused:false,lastError:"HTTP 404",excludeShorts:true})).toContain("regular feed");
});

it("leaves previous backups in place for no-op queue actions",async()=>{
  const {store,recovery,video}=await fixture();
  await store.setVideoStatus(video.id,"watched");
  const ids=new Set([video.id]);
  expect(await store.markNewAsUnwatched(ids)).toBe(0);
  expect(await store.bulkUpdate(ids,"watched")).toBe(0);
  expect(await store.cleanup(ids)).toBe(0);
  expect(await recovery.list()).toHaveLength(0);
});

it("releases the request slot and redacts synchronous transport errors",async()=>{
  const client=new ObsidianHttpClient({transport:()=>{throw Error("private details");}});
  await expect(client.get("https://www.youtube.com/feeds/videos.xml?channel_id=UCdemoSystemsLab00000001"))
    .rejects.toThrow(/^Network failure while contacting YouTube\.$/);
  expect(client.getUnderlyingInFlightCount()).toBe(0);
});
