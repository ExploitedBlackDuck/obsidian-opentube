import { it } from "node:test";
import { expect } from "expect";
import { health } from "../src/ui/health";
import { buildDemoLibraryData } from "../src/demo/demoData";
it("prioritizes paused and failed feeds over cached successes", () => {
  const ch = Object.values(buildDemoLibraryData().channels)[0];
  const base = {...ch, paused:false, lastError:undefined,lastSuccessfulRefreshAt:undefined};
  expect(health(base)).toBe("Unchecked");
  const ok = {...base,lastSuccessfulRefreshAt:new Date().toISOString()};
  expect(health(ok)).toBe("Healthy");
  expect(health({...ok,lastError:"Offline"})).toBe("Failed");
  expect(health({...ok,lastError:"Offline",paused:true})).toBe("Paused");
});

import { OpenTubeStore,MemoryStorageAdapter } from "../src/storage/store";
import { DashboardController } from "../src/ui/dashboardController";
import { exportLibraryJson,importLibraryJson } from "../src/storage/importExport";
import { queryVideos } from "../src/services/queryService";

it("persists a live search and restores it from backup without duplicates",async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
  await store.load();
  const c = new DashboardController({sidebarSection:"all",status:"new",sortOrder:"oldest"});
  expect(await store.saveSearch("Queue",c.toVideoQuery())).toBe(true);
  expect(await store.saveSearch("queue",c.toVideoQuery())).toBe(false);
  await store.load();
  const target = new OpenTubeStore(new MemoryStorageAdapter());
  const raw = exportLibraryJson(store.getData());
  await importLibraryJson(target,raw);
  await importLibraryJson(target,raw);
  expect(target.getData().savedSearches).toHaveLength(1);
  const {query} = target.getData().savedSearches[0];
  const first = queryVideos(target.getData(),query);
  await target.setVideoStatus(first[0].id,"watched");
  expect(queryVideos(target.getData(),query)).toHaveLength(first.length-1);
  await target.deleteSearch("Queue");
  await target.load();
  expect(target.getData().savedSearches).toHaveLength(0);
});

it("applies bulk changes once, ignores missing IDs and keeps Watch Later independent",async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
  await store.load();
  const [one,two,other] = store.listVideos().filter(v => v.watchStatus === "new");
  const ids = new Set([one.id,two.id,"missing"]);
  let events = 0;
  store.subscribe(() => events++);
  expect(await store.bulkUpdate(ids,"watched")).toBe(2);
  expect(await store.bulkUpdate(ids,"watched")).toBe(0);
  expect(events).toBe(1);
  await store.bulkUpdate(ids,"later");
  await store.load();
  expect(store.getVideo(one.id)).toMatchObject({watchLater:true,watchStatus:"watched"});
  expect(store.getVideo(other.id)?.watchStatus).toBe("new");
  expect(await store.bulkUpdate(ids,"remove_later")).toBe(2);
  expect(store.getVideo(two.id)?.watchLaterAddedAt).toBeUndefined();
});

it("keeps a favorite in its collection through restart and JSON restore",async()=>{
  const store = new OpenTubeStore(new MemoryStorageAdapter(buildDemoLibraryData()));
  await store.load();
  const {id,collectionId} = store.listChannels().find(ch=>ch.collectionId)!;
  await store.updateChannel(id,{favorite:true});
  await store.load();
  const copy = new OpenTubeStore(new MemoryStorageAdapter());
  await importLibraryJson(copy,exportLibraryJson(store.getData()));
  expect(copy.getChannel(id)).toMatchObject({favorite:true,collectionId});
  await copy.updateChannel(id,{favorite:false});
  await copy.load();
  expect(copy.getChannel(id)).toMatchObject({favorite:false,collectionId});
});

import { OpenTubeDashboardView } from "../src/ui/dashboardView";
it("leaves native Enter and Space activation to focused links and buttons",()=>{
  const view = Object.create(OpenTubeDashboardView.prototype);
  for (const key of ["Enter"," "]) {
    expect(()=>view.handleKeyDown({key,target:{closest:()=>({})}})).not.toThrow();
  }
});
