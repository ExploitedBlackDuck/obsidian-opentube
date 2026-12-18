import { describe, it } from "node:test";
import { expect } from "expect";
import { spyOn } from "jest-mock";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";

const CH_A = "UCrestartTestChannel0001";
const CH_B = "UCrestartTestChannel0002";

describe("Queue Persistence, Nested Collections & Plugin Restart Behavior", () => {
  it("persists collections, channels, queue statuses, watch later, and cached feeds across plugin restarts", async () => {
    const adapter = new MemoryStorageAdapter();

    // Session 1
    const store1 = new OpenTubeStore(adapter);
    await store1.load();
    const rootCol = await store1.createCollection("Engineering");
    const subCol = await store1.createCollection("Compilers", rootCol.id);

    await store1.addChannel({ id: CH_A, title: "Alpha", collectionId: subCol.id });
    await store1.addChannel({ id: CH_B, title: "Beta", collectionId: null });

    await store1.mergeFeedEntries(
      CH_A,
      [
        {
          videoId: "Persist0001",
          channelId: CH_A,
          channelTitle: "Alpha",
          title: "Video One",
          url: "https://www.youtube.com/watch?v=Persist0001",
          description: "Desc 1",
          publishedAt: "2026-11-20T10:00:00Z",
        },
        {
          videoId: "Persist0002",
          channelId: CH_A,
          channelTitle: "Alpha",
          title: "Video Two",
          url: "https://www.youtube.com/watch?v=Persist0002",
          description: "Desc 2",
          publishedAt: "2026-11-21T10:00:00Z",
        },
      ],
      "2026-11-22T12:00:00Z",
    );

    await store1.setVideoStatus("Persist0001", "watched");
    await store1.setVideoStatus("Persist0002", "watching");
    await store1.toggleWatchLater("Persist0002", true);
    await store1.updateSettings({ refreshIntervalMinutes: 45, loadRemoteThumbnails: false });
    await store1.flushSave();

    // Simulate Obsidian restart: fresh OpenTubeStore reading from the same StorageAdapter
    const store2 = new OpenTubeStore(adapter);
    await store2.load();

    expect(store2.getSettings().refreshIntervalMinutes).toBe(45);
    expect(store2.getSettings().loadRemoteThumbnails).toBe(false);
    expect(store2.getCollectionPath(subCol.id)).toBe("Engineering/Compilers");
    expect(store2.getChannel(CH_A)?.collectionId).toBe(subCol.id);
    expect(store2.getChannel(CH_A)?.cachedFeed?.videoIds).toEqual([
      "Persist0001",
      "Persist0002",
    ]);
    expect(store2.getVideo("Persist0001")?.watchStatus).toBe("watched");
    expect(store2.getVideo("Persist0002")?.watchStatus).toBe("watching");
    expect(store2.getVideo("Persist0002")?.watchLater).toBe(true);
  });

  it("prevents collection cycles and safely re-parents children on collection delete", async () => {
    const store = new OpenTubeStore(new MemoryStorageAdapter());
    await store.load();

    const parent = await store.createCollection("Parent");
    const child = await store.createCollection("Child", parent.id);
    const grandChild = await store.createCollection("GrandChild", child.id);
    await store.addChannel({ id: CH_A, title: "Alpha", collectionId: child.id });

    // Cannot move Parent into GrandChild
    await expect(store.moveCollection(parent.id, grandChild.id)).rejects.toThrow();

    // Deleting Child re-parents GrandChild and channel to Parent
    await store.deleteCollection(child.id);
    expect(store.getCollection(grandChild.id)?.parentId).toBe(parent.id);
    expect(store.getChannel(CH_A)?.collectionId).toBe(parent.id);
  });

  it("recovers safely from partially corrupted persisted JSON on restart", async () => {
    const adapter = new MemoryStorageAdapter();
    await adapter.save({
      savedSearches: [],
      schemaVersion: 1,
      settings: { loadRemoteThumbnails: true, refreshIntervalMinutes: -999, maxConcurrentRequests: 999 } as never,
      collections: {
        c1: { id: "c1", name: "LoopA", parentId: "c2", sortOrder: 0, createdAt: "2026-01-01" },
        c2: { id: "c2", name: "LoopB", parentId: "c1", sortOrder: 0, createdAt: "2026-01-01" },
      },
      channels: {
        bad_id: { id: "bad_id", title: "Should Drop" } as never,
        [CH_A]: {
          id: CH_A,
          title: "Valid Channel",
          url: "https://evil.example.com",
          feedUrl: "https://evil.example.com",
          excludeShorts: false,
          collectionId: "missing_col",
          addedAt: "2026-01-01",
          consecutiveFailures: -3,
        },
      },
      videos: {
        BadVid: { id: "BadVid", channelId: CH_A, title: "Invalid" } as never,
        GoodVid0001: {
          id: "GoodVid0001",
          channelId: CH_A,
          channelTitle: "Valid Channel",
          title: "Recovered Video",
          url: "https://evil.example.com/phish",
          thumbnailUrl: "https://evil.example.com/pixel.png",
          description: "Safe",
          publishedAt: "2026-11-20T00:00:00Z",
          discoveredAt: "2026-11-20T00:00:00Z",
          lastSeenInFeedAt: "2026-11-20T00:00:00Z",
          inLatestFeed: true,
          watchStatus: "watched",
          watchLater: false,
        },
      },
    });

    const store = new OpenTubeStore(adapter);
    await store.load();

    // Clamped settings
    expect(store.getSettings().refreshIntervalMinutes).toBe(5);
    expect(store.getSettings().maxConcurrentRequests).toBe(6);

    // Invalid IDs dropped, valid URLs re-canonicalized
    expect(store.listChannels()).toHaveLength(1);
    expect(store.getChannel(CH_A)?.url).toBe(`https://www.youtube.com/channel/${CH_A}`);
    expect(store.getChannel(CH_A)?.collectionId).toBeNull();
    expect(store.getVideo("GoodVid0001")?.url).toBe(
      "https://www.youtube.com/watch?v=GoodVid0001",
    );
    expect(store.getVideo("GoodVid0001")?.thumbnailUrl).toBe(
      "https://i.ytimg.com/vi/GoodVid0001/hqdefault.jpg",
    );
  });
});

it("warns once on repeated failures and restores the latest snapshot on retry", async () => {
  const adapter = new MemoryStorageAdapter();
  const store = new OpenTubeStore(adapter);
  const save = spyOn(adapter, "save");
  const log = spyOn(console, "error").mockImplementation(() => {});
  const warnings: boolean[] = [];
  store.subscribe(e => {
    if (e.kinds.has("save-state")) warnings.push(store.hasSaveError);
  });
  try {
    save.mockRejectedValue(new Error("Full disk"));
    await store.addChannel({ id: CH_A, title: "Alpha" });
    await store.addChannel({ id: CH_B, title: "Beta" });
    expect(await store.retrySave()).toBe(false);
    expect(warnings).toEqual([true]);
    expect(adapter.getRawSnapshot()).toBeNull();
    save.mockRestore();
    expect(await store.retrySave()).toBe(true);
    expect(warnings).toEqual([true, false]);
    const restarted = new OpenTubeStore(adapter);
    await restarted.load();
    expect(restarted.listChannels()).toHaveLength(2);
  } finally {
    log.mockRestore();
    save.mockRestore();
  }
});

it("coalesces concurrent mutations and isolates an in-flight snapshot",async()=>{
  const adapter = new MemoryStorageAdapter();
  const original = adapter.save.bind(adapter);
  let release!:()=>void;
  const gate = new Promise<void>(resolve=>{release=resolve;});
  const save = spyOn(adapter,"save").mockImplementation(async data=>{await gate;await original(data);});
  const store = new OpenTubeStore(adapter);
  const first = store.addChannel({id:CH_A,title:"First"});
  await Promise.resolve();
  const rest = Array.from({length:100},(_,i)=>store.updateChannel(CH_A,{title:"Update "+i}));
  expect(save.mock.calls[0][0].channels[CH_A].title).toBe("First");
  release();
  await Promise.all([first,...rest]);
  expect(save).toHaveBeenCalledTimes(2);
  await store.load();
  expect(store.getChannel(CH_A)?.title).toBe("Update 99");
});

it("defaults to manual checks while retaining explicit network preferences",async()=>{
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  expect(store.getSettings()).toMatchObject({autoRefreshEnabled:false,refreshOnStartup:false,loadRemoteThumbnails:false});
  const enabled={autoRefreshEnabled:true,refreshOnStartup:true,loadRemoteThumbnails:true};
  await store.updateSettings(enabled);
  await store.load();
  expect(store.getSettings()).toMatchObject(enabled);
});
