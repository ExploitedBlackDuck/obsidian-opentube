import { it } from "node:test";
import { expect } from "expect";
import {duckArguments} from "../src/services/playback";
import {RefreshService} from "../src/services/refreshService";
import {OpenTubeStore, MemoryStorageAdapter} from "../src/storage/store";
import {HostRateLimiter} from "../src/network/rateLimiter";

const id = "UC1234567890abcdefghij12";
async function setup() {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  await store.addChannel({id,title:"Lab"});
  const calls:string[] = [];
  const mode = {primary:200, alternate:200};
  const limiter = new HostRateLimiter({maxConcurrentRequests:1,minHostRequestIntervalMs:350,now:()=>1000,sleep:async()=>{}});
  const service = new RefreshService(store,{async get(url) {
    calls.push(url);
    const alt = url.includes("playlist_id=");
    const items = alt ? ["11111111111","22222222222"] : ["11111111111"];
    return {url, status:alt ? mode.alternate : mode.primary, headers:{etag:alt?"history":"primary"},
      text:'<feed><yt:channelId>'+id+'</yt:channelId><title>Lab</title>'+items.map(v=>'<entry><yt:videoId>'+v+'</yt:videoId><title>Title</title></entry>').join("")+'</feed>'};
  }},limiter);
  return {store,service,calls,mode};
}
it("merges only extra uploads, retaining primary cache and notification counts",async()=>{
  const {store,service,mode}=await setup();
  const result=await service.refreshChannel(id);
  expect(result).toMatchObject({ok:true,newVideosCount:1,historyAdded:1});
  expect(store.getChannel(id)?.cachedFeed?.etag).toBe("primary");
  expect(store.getVideo("22222222222")?.watchStatus).toBe("unwatched");
  await store.setVideoStatus("22222222222","watched");
  mode.primary=304;
  expect((await service.refreshAll()).results[0]).toMatchObject({historyAdded:0,newVideosCount:0});
  expect(store.getVideo("22222222222")?.watchStatus).toBe("watched");
  expect(store.listVideos()).toHaveLength(2);
});
it("keeps a successful refresh when history is unavailable",async()=>{
  const {service,mode,store}=await setup();
  mode.alternate=503;
  expect(await service.refreshChannel(id)).toMatchObject({ok:true,historyUnavailable:true});
  expect(store.getChannel(id)?.consecutiveFailures).toBe(0);
});
it("honors single feed preferences and avoids adding Shorts to long-form subscriptions",async()=>{
  const {service,store,calls}=await setup();
  await store.updateSettings({dualFeed:false,playback:"duckduckgo"});
  await store.load();
  expect(store.getSettings()).toMatchObject({dualFeed:false,playback:"duckduckgo"});
  await service.refreshChannel(id);
  expect(calls).toHaveLength(1);
  await store.updateSettings({dualFeed:true});
  await store.updateChannel(id,{excludeShorts:true});
  await service.refreshChannel(id);
  expect(calls).toHaveLength(2);
  expect(calls[1]).toContain("playlist_id=UULF");
});
it("passes only the canonical video URL to the fixed Mac browser",()=>{
  expect(duckArguments("11111111111")).toEqual(["-b","com.duckduckgo.macos.browser","https://www.youtube.com/watch?v=11111111111"]);
  expect(()=>duckArguments("11111111111&token=secret")).toThrow();
});
