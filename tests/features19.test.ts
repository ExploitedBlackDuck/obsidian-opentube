import { it } from "node:test";
import { expect } from "expect";
import { parseYouTubeAtomFeed } from "../src/network/atomFeedParser";
import { HostRateLimiter } from "../src/network/rateLimiter";
import { refreshDue, RefreshService } from "../src/services/refreshService";
import { clock, formatOf, parseDuration } from "../src/services/videoFormat";
import { historyRows } from "../src/storage/historyCsv";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { queryVideos } from "../src/services/queryService";
const id = "UC1234567890abcdefghij12";
async function setup(){
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const {channel} = await store.addChannel({id,title:"Example"});
  return {store,channel};
}
const xml = '<feed><yt:channelId>'+id+'</yt:channelId><entry><yt:videoId>sampleVid01</yt:videoId><link href="https://www.youtube.com/shorts/sampleVid01"/><title>Example</title><media:group><media:content duration="65"/></media:group></entry></feed>';
it("uses supplied duration and a Shorts link without inferring type from length",()=>{
 const [item] = parseYouTubeAtomFeed(xml).feed.entries;
 expect(item.format).toBe("short");
 expect(clock(item.durationSeconds!)).toBe("1:05");
 expect(parseDuration("1:02:03")).toBe(3723);
 expect(parseDuration("1:60")).toBeUndefined();
 expect(formatOf({title:"Test",description:"#Shorts"})).toBe("short");
 expect(formatOf({title:"Live: lab",description:""})).toBe("live");
 expect(formatOf({title:"We live here",description:""})).toBe("video");
});
it("preserves old preferences and new metadata through restart, filtering and later refreshes",async()=>{
 const {store,channel}=await setup();
 expect(store.getSettings().playback).toBe("browser");
 await store.updateSettings({playback:"embedded",notifyNew:false});
 await store.updateChannel(id,{intervalMinutes:5});
 await store.mergeFeedEntries(id,parseYouTubeAtomFeed(xml).feed.entries,new Date().toISOString());
 await store.setVideoMetadata("sampleVid01","live",3602);
 await store.mergeFeedEntries(id,parseYouTubeAtomFeed(xml).feed.entries,new Date().toISOString());
 await store.load();
 expect(store.getSettings()).toMatchObject({playback:"embedded",notifyNew:false});
 expect(store.getChannel(channel.id)?.intervalMinutes).toBe(5);
 expect(queryVideos(store.getData(),{format:"live"})[0].durationSeconds).toBe(3602);
 expect(queryVideos(store.getData(),{format:"short"})).toHaveLength(0);
});
it("imports 50 keyless rows without duplicate writes or resetting watched state",async()=>{
 const {store,channel}=await setup();
 const csv="video_id,title,published,format,duration\n"+Array.from({length:50},(_,i)=>String(i).padStart(11,"0") + ',"A, B",2026-12-01,video,3:30').join("\n");
 const entries=historyRows(csv,channel);
 expect(await store.addHistory(id,entries)).toBe(50);
 await store.setVideoStatus(entries[0].videoId,"watched");
 expect(await store.addHistory(id,entries)).toBe(0);
 expect(store.getVideo(entries[0].videoId)?.watchStatus).toBe("watched");
 expect(()=>historyRows(csv.replace("12-01","02-31"),channel)).toThrow();
});
it("checks only due channels and keeps paused channels out",async()=>{
 const {store,channel}=await setup();
 const now=Date.parse(channel.addedAt)+300000;
 expect(refreshDue(channel,30,now)).toBe(false);
 await store.updateChannel(id,{intervalMinutes:5});
 expect(refreshDue(channel,30,now)).toBe(true);
 expect(refreshDue({...channel,paused:true},30,now)).toBe(false);
 const service = new RefreshService(store,{get: async url=>({url,status:200,headers:{},text:xml})},new HostRateLimiter({maxConcurrentRequests:1,minHostRequestIntervalMs:350}));
 expect((await service.refreshAll({dueAt:now-1})).totalChannels).toBe(0);
 expect((await service.refreshAll({dueAt:now})).newVideosTotal).toBe(1);
});
it("adds alternate feed history without replacing the main feed",async()=>{
 const {store,channel}=await setup();
 const service = new RefreshService(store,{get: async url=>{expect(url).toContain("playlist_id=UULF");return {url,status:200,headers:{},text:xml};}},new HostRateLimiter({maxConcurrentRequests:1,minHostRequestIntervalMs:350}));
 expect(await service.checkOtherFeed(id)).toEqual({added:1,found:1});
 expect(channel.cachedFeed).toBeUndefined();
 expect(store.getVideo("sampleVid01")?.watchStatus).toBe("unwatched");
});
