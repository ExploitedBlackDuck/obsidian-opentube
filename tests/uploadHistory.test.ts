import { it } from "node:test";
import { expect } from "expect";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { loadUploads } from "../src/network/uploadHistory";

for (const count of [30, 50] as const) it(`loads ${count} uploads without overwriting the feed or viewing state`, async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const id = "UC1234567890abcdefghij12";
  const {channel} = await store.addChannel({id,title:"test"});
  const mock: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(url.href).not.toContain("test-secret");
    expect(options).toMatchObject({redirect:"error", credentials:"omit", referrerPolicy:"no-referrer"});
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.headers).toEqual({"X-Goog-Api-Key":"test-secret"});
    if (url.pathname.endsWith("/channels")) return Response.json({items:[{id,contentDetails:{relatedPlaylists:{uploads:"UU1234567890abcdefghij12"}}}]});
    expect(url.searchParams.get("maxResults")).toBe(String(count));
    return Response.json({items:Array.from({length:count},(_,i)=>({
      snippet:{title:"Video "+i,videoOwnerChannelId:id},
      contentDetails:{videoId:String(i).padStart(11,"0"),videoPublishedAt:"2026-11-30T00:00:00Z"}
    }))});
  };
  const rows = await loadUploads(channel,count,"test-secret",new AbortController().signal,mock);
  expect(rows.length).toBe(count);
  await store.mergeFeedEntries(id,rows.slice(0,15),new Date().toISOString(),{etag:"original"});
  await store.setVideoStatus(rows[0].videoId,"watched");
  expect(await store.addHistory(id,rows)).toBe(count-15);
  expect(await store.addHistory(id,rows)).toBe(0);
  expect(channel.cachedFeed?.entryCount).toBe(15);
  expect(channel.cachedFeed?.etag).toBe("original");
  expect(store.getVideo(rows[0].videoId)?.watchStatus).toBe("watched");
  expect(JSON.stringify(store.getData())).not.toContain("test-secret");
  const next = {...rows[0],videoId:"nextUpload1"};
  await store.mergeFeedEntries(id,[next,...rows.slice(0,14)],new Date().toISOString());
  expect(store.listVideos()).toHaveLength(count+1);
  expect(store.getVideo(next.videoId)?.watchStatus).toBe("new");
  await store.updateChannel(id,{excludeShorts:true});
  expect(channel.cachedFeed).toBeUndefined();
});

it("stops before sending the key a second time if the modal closes",async()=>{
  const store=new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const id="UC1234567890abcdefghij12";
  const {channel}=await store.addChannel({id,title:"Test"});
  const abort=new AbortController();
  let calls=0;
  const transport:typeof fetch=async()=>{
    calls++;
    abort.abort();
    return Response.json({items:[{id,contentDetails:{relatedPlaylists:{uploads:"UU1234567890abcdefghij12"}}}]});
  };
  await expect(loadUploads(channel,30,"test",abort.signal,transport)).rejects.toThrow("cancelled");
  expect(calls).toBe(1);
});
