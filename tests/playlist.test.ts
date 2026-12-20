import { it } from "node:test";
import { expect } from "expect";
import { parseChannelInput,buildChannelFeedUrl,validateYouTubeFetchUrl } from "../src/security/urlValidator";
import { OpenTubeStore, MemoryStorageAdapter } from "../src/storage/store";
import { RefreshService } from "../src/services/refreshService";
import { HostRateLimiter } from "../src/network/rateLimiter";
import { queryVideos,computeLibraryCounts } from "../src/services/queryService";
import { parseYouTubeAtomFeed } from "../src/network/atomFeedParser";
const pl = "PL" + "a".repeat(32), creator = "UC" + "b".repeat(22);
const url = "https://www.youtube.com/playlist?list=" + pl;
const entry = (n:string,ch:string) => '<entry><yt:videoId>'+n.repeat(11)+'</yt:videoId><yt:channelId>'+ch+'</yt:channelId><title>Episode</title></entry>';
const xml = '<feed><id>yt:playlist:'+pl+'</id><title>Show</title>'+entry("1",creator)+entry("2","UC"+"c".repeat(22))+'</feed>';
it("restricts playlists to validated single public identifiers",()=>{
  expect(parseChannelInput(url+"&si=ignored")).toMatchObject({channelId:pl});
  expect(validateYouTubeFetchUrl(buildChannelFeedUrl(pl)).search).toBe("?playlist_id="+pl);
  for(const invalid of [url+"&list="+pl,url.replace(pl,"WL"),url.replace("youtube.com","youtube.com.example.org")])
    expect(()=>parseChannelInput(invalid)).toThrow();
  expect(()=>parseYouTubeAtomFeed(xml,{fallbackChannelId:pl.toUpperCase()})).toThrow();
  expect(()=>parseYouTubeAtomFeed(xml,{fallbackChannelId:creator})).toThrow();
});
it("refreshes one multi-author playlist without duplicating a channel video or losing state",async()=>{
  const adapter = new MemoryStorageAdapter();
  const store = new OpenTubeStore(adapter);
  await store.load();
  await store.addChannel({id:creator,title:"Creator"});
  await store.addChannel({id:pl,title:"Test",excludeShorts:true});
  const entries = parseYouTubeAtomFeed(xml,{fallbackChannelId:pl}).feed.entries;
  await store.mergeFeedEntries(creator,[entries[0]],new Date().toISOString());
  await store.setVideoStatus("11111111111","watched");
  const calls:string[]=[];
  const service=new RefreshService(store,{async get(url){calls.push(url);return {url,status:200,headers:{},text:xml};}},
    new HostRateLimiter({maxConcurrentRequests:1,minHostRequestIntervalMs:350}));
  expect(await service.refreshChannel(pl)).toMatchObject({ok:true,newVideosCount:1});
  expect(calls).toEqual([buildChannelFeedUrl(pl)]);
  const loaded=new OpenTubeStore(adapter);
  await loaded.load();
  expect(queryVideos(loaded.getData(),{channelId:pl,sidebarSection:"all"})).toHaveLength(2);
  expect(computeLibraryCounts(loaded.getData()).totalByChannel[pl]).toBe(2);
  await loaded.mergeFeedEntries(creator,[],new Date().toISOString());
  expect(loaded.getVideo("11111111111")?.inLatestFeed).toBe(true);
  await loaded.mergeFeedEntries(pl,[],new Date().toISOString());
  expect(loaded.getVideo("11111111111")?.inLatestFeed).toBe(false);
  expect(queryVideos(loaded.getData(),{search:"Show",sidebarSection:"all"})).toHaveLength(2);
  await loaded.removeChannel(pl,true);
  expect(loaded.listVideos()).toHaveLength(1);
  expect(loaded.getVideo("11111111111")?.watchStatus).toBe("watched");
});
it("round trips playlist subscriptions through OPML and JSON",async()=>{
  const {exportSubscriptionsOpml,importSubscriptionsOpml}=await import("../src/storage/importExport");
  const origin=new OpenTubeStore(new MemoryStorageAdapter()),dest=new OpenTubeStore(new MemoryStorageAdapter());
  await origin.load();await dest.load();
  await origin.addChannel({id:pl,title:"Podcast"});
  await importSubscriptionsOpml(dest,exportSubscriptionsOpml(origin.getData()));
  expect(dest.getChannel(pl)?.feedUrl).toEqual(buildChannelFeedUrl(pl));
  await origin.mergeFeedEntries(pl,parseYouTubeAtomFeed(xml,{fallbackChannelId:pl}).feed.entries,new Date().toISOString());
  await dest.mergeImportedData(JSON.parse(JSON.stringify(origin.getData())));
  expect(dest.getVideo("11111111111")?.playlistIds).toEqual([pl]);
});
