import { describe, it } from "node:test";
import { expect } from "expect";
import {
  MemoryVaultAdapter,
  NoteService,
} from "../src/services/noteService";
import {
  OpenMarksBookmarkInput,
  OpenMarksBridge,
  OpenMarksPluginApi,
} from "../src/services/openMarksBridge";
import { buildDemoLibraryData } from "../src/demo/demoData";
import { DEFAULT_SETTINGS } from "../src/types/models";

describe("Obsidian Notes, Bases Compatibility & OpenMarks Integration", () => {
  it("creates Bases-compatible YAML notes and preserves user-written content on metadata updates", async () => {
    const vault = new MemoryVaultAdapter();
    const noteService = new NoteService(vault);
    const data = buildDemoLibraryData();
    const video = data.videos["dSysVid0001"];
    const channel = data.channels[video.channelId];

    // 1. Initial creation
    const created = await noteService.createOrUpdateVideoNote(
      video,
      channel,
      "Engineering/Systems & Compilers",
      DEFAULT_SETTINGS,
      "Initial takeaway: acquire/release ordering is sufficient for SPSC queues.",
    );
    expect(created.created).toBe(true);

    const initialMd = await vault.read(created.path);
    expect(initialMd).toContain("type: youtube-video");
    expect(initialMd).toContain('video_id: "dSysVid0001"');
    expect(initialMd).toContain("published: 2026-11-24");
    expect(initialMd).toContain("status: new");
    expect(initialMd).toContain("watch_later: true");
    expect(initialMd).toContain("  - opentube");
    expect(initialMd).toContain("Initial takeaway: acquire/release ordering");

    // 2. User edits custom frontmatter + adds rich personal Markdown notes
    const userEdited = initialMd
      .replace("tags:\n", "rating: 5\nproject: \"[[Kernel Study]]\"\ntags:\n")
      .concat("\n### Follow-up Reading\n- Check memory barriers on ARM64.\n");
    await vault.modify(created.path, userEdited);

    // 3. Video status changes to watched & watchLater=false; sync note
    const updatedVideo = {
      ...video,
      notePath: created.path,
      watchStatus: "watched" as const,
      watchLater: false,
    };
    const updated = await noteService.createOrUpdateVideoNote(
      updatedVideo,
      channel,
      "Engineering/Systems & Compilers",
      DEFAULT_SETTINGS,
    );
    expect(updated.created).toBe(false);

    const finalMd = await vault.read(created.path);
    // OpenTube frontmatter updated
    expect(finalMd).toContain("status: watched");
    expect(finalMd).toContain("watch_later: false");
    // Custom frontmatter preserved
    expect(finalMd).toContain("rating: 5");
    expect(finalMd).toContain('project: "[[Kernel Study]]"');
    // User-written body preserved verbatim!
    expect(finalMd).toContain("Initial takeaway: acquire/release ordering");
    expect(finalMd).toContain("### Follow-up Reading\n- Check memory barriers on ARM64.");

    // 4. Generate Obsidian Bases .base file
    const baseRes = await noteService.ensureBasesFile(DEFAULT_SETTINGS);
    expect(baseRes.created).toBe(true);
    const baseYaml = await vault.read(baseRes.path);
    expect(baseYaml).toContain('file.hasTag("opentube")');
    expect(baseYaml).toContain('name: "Unwatched Queue"');
    expect(baseYaml).toContain('filters:\n      and:\n        - status != "watched"');
    expect(baseYaml).toContain('name: "Watch Later"');
    expect(baseYaml).toContain('name: "Watched History"');
  });

  it("saves video links to OpenMarks folder without creating duplicates across URL variants", async () => {
    const vault = new MemoryVaultAdapter();
    const bridge = new OpenMarksBridge(vault);
    const data = buildDemoLibraryData();
    const video = data.videos["dLocVid0001"];

    // Pre-existing bookmark saved with a short youtu.be URL + timestamp
    await vault.ensureFolder("OpenMarks");
    await vault.create(
      "OpenMarks/Manual Bookmark.md",
      "---\nurl: https://youtu.be/dLocVid0001?t=90\n---\nGreat video!",
    );

    const dupResult = await bridge.saveVideo(video, "Engineering/Local-First Software", DEFAULT_SETTINGS);
    expect(dupResult.status).toBe("duplicate");
    expect(await vault.listMarkdownFiles("OpenMarks")).toHaveLength(1);

    // Different video saves cleanly, and second save attempt is caught as duplicate
    const video2 = data.videos["dLocVid0002"];
    const firstSave = await bridge.saveVideo(video2, "Engineering/Local-First Software", DEFAULT_SETTINGS);
    expect(firstSave.status).toBe("saved");
    expect(await vault.listMarkdownFiles("OpenMarks")).toHaveLength(2);

    const secondSave = await bridge.saveVideo(video2, "Engineering/Local-First Software", DEFAULT_SETTINGS);
    expect(secondSave.status).toBe("duplicate");
    expect(await vault.listMarkdownFiles("OpenMarks")).toHaveLength(2);
  });

  it("uses live OpenMarks plugin API when installed and prevents duplicates", async () => {
    const vault = new MemoryVaultAdapter();
    const savedInPlugin: OpenMarksBookmarkInput[] = [];
    const mockApi: OpenMarksPluginApi = {
      listUrls: () => savedInPlugin.map((b) => b.url),
      addBookmark: (b) => {
        savedInPlugin.push(b);
        return `openmarks:${b.videoId}`;
      },
    };

    const bridge = new OpenMarksBridge(vault, () => mockApi);
    const data = buildDemoLibraryData();
    const video = data.videos["dOptVid0001"];

    const r1 = await bridge.saveVideo(video, "Science & Design", DEFAULT_SETTINGS);
    expect(r1.status).toBe("saved");
    expect(savedInPlugin).toHaveLength(1);

    const r2 = await bridge.saveVideo(video, "Science & Design", DEFAULT_SETTINGS);
    expect(r2.status).toBe("duplicate");
    expect(savedInPlugin).toHaveLength(1);
  });
});

import { openMarksAdapter } from "../src/services/openMarksBridge";
it("waits for OpenMarks initialization and links an existing short URL", async () => {
  const video = buildDemoLibraryData().videos.dOptVid0001;
  const items: {url:string;path:string}[] = [];
  const host = { initialization: Promise.resolve().then(() => {
    items.push({url:"https://youtu.be/"+video.id+"?t=42",path:"existing.md"});
  }),store:{all:()=>items,create:async()=>{throw Error("Unexpected write");}}};
  const bridge = new OpenMarksBridge(new MemoryVaultAdapter(),()=>openMarksAdapter(host));
  expect(await bridge.saveVideo(video,"Lab",DEFAULT_SETTINGS)).toMatchObject({status:"duplicate",ref:"existing.md"});
});
it("coalesces simultaneous saves and passes collection and tags to the store", async () => {
  const video = buildDemoLibraryData().videos.dOptVid0001;
  const drafts: unknown[] = [];
  const host = {store:{all:()=>[],create:async(draft:unknown)=>{drafts.push(draft);return {path:"item.md"};}}};
  const bridge = new OpenMarksBridge(new MemoryVaultAdapter(),()=>openMarksAdapter(host));
  const save = ()=>bridge.saveVideo(video,"Lab/Video",DEFAULT_SETTINGS);
  await Promise.all([save(),save()]);
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({collection:"Lab/Video",url:video.url,tags:expect.arrayContaining(["youtube"])});
});
it("never writes a fallback note in plugin-only mode",async()=>{
  const vault = new MemoryVaultAdapter();
  const bridge = new OpenMarksBridge(vault,()=>({}));
  expect((await bridge.saveVideo(buildDemoLibraryData().videos.dOptVid0001,"",{...DEFAULT_SETTINGS,openMarksMode:"plugin-api"})).status).toBe("disabled");
  expect(vault.files.size).toBe(0);
});

import { timestampNote } from "../src/services/noteService";
it("links manual timestamps and rejects malformed time components",()=>{
  expect(timestampNote("dSysVid0001","1:02:03","Topic")).toContain("&t=3723s) Topic");
  expect(timestampNote("dSysVid0001","0:00","")).toContain("&t=0s)");
  expect(timestampNote("dSysVid0001","90:01","")).toContain("&t=5401s)");
  for(const t of ["0:60","1:61:00","-2:34","1:2","xyz"]) expect(()=>timestampNote("dSysVid0001",t,"")).toThrow();
});
it("appends without losing personal text and refuses unrelated notes",async()=>{
  const vault = new MemoryVaultAdapter();
  const service = new NoteService(vault);
  const video = buildDemoLibraryData().videos.dOptVid0001;
  const save = (text:string)=>service.createOrUpdateVideoNote(video,undefined,"",DEFAULT_SETTINGS,text);
  const {path} = await save("Keep this");
  await save(timestampNote(video.id,"2:15","Diagram"));
  expect(await vault.read(path)).toMatch(/Keep this[\s\S]*&t=135s\) Diagram/);
  await vault.modify(path,"Unrelated note");
  await expect(save("Skip this")).rejects.toThrow();
  expect(await vault.read(path)).toBe("Unrelated note");
});

it("never overwrites an existing Base or accepts non-note targets",async()=>{
  const vault=new MemoryVaultAdapter();
  const notes=new NoteService(vault);
  await vault.create(DEFAULT_SETTINGS.basesFilePath,"personal layout");
  await notes.ensureBasesFile(DEFAULT_SETTINGS);
  expect(await vault.read(DEFAULT_SETTINGS.basesFilePath)).toBe("personal layout");
  await expect(notes.ensureBasesFile({...DEFAULT_SETTINGS,basesFilePath:"keep.md"})).rejects.toThrow();
  for(const notePath of [".obsidian/data.md","../outside.md","image.png","/absolute.md"]){
    await expect(notes.createOrUpdateVideoNote({...buildDemoLibraryData().videos.dOptVid0001,notePath},undefined,"",DEFAULT_SETTINGS)).rejects.toThrow();
  }
  expect(vault.files.size).toBe(1);
});
it("renders feed embeds as text and retains user Markdown", async()=>{
  const vault=new MemoryVaultAdapter();
  const notes=new NoteService(vault);
  const video={...buildDemoLibraryData().videos.dOptVid0001,description:"![[Private]] ![pic](https://example.org/pic)"};
  const {path}=await notes.createOrUpdateVideoNote(video,undefined,"",DEFAULT_SETTINGS,"[[My note]]");
  const body=await vault.read(path);
  expect(body).not.toContain("![");
  expect(body).toContain("[[My note]]");
});

describe("Automatic watch properties", () => {
  for (const nl of ["\n", "\r\n"]) it(`preserves comments, custom fields and body with ${JSON.stringify(nl)}`, async () => {
    const vault = new MemoryVaultAdapter();
    const video = buildDemoLibraryData().videos.dSysVid0001;
    video.notePath = "OpenTube/Videos/test.md";
    video.watchStatus = "watched";
    video.watchLater = true;
    const original = ["---", "type: youtube-video", 'video_id: "dSysVid0001"', "status: new # keep", "watch_later: false", "custom: true", "---", "status: new", "my text"].join(nl);
    await vault.create(video.notePath, original);
    await new NoteService(vault).syncWatchFields(video);
    expect(await vault.read(video.notePath)).toBe(original.replace("new #", "watched #").replace("false","true"));
  });
  it("doesn't create or overwrite a missing or mismatched linked note", async () => {
    const vault = new MemoryVaultAdapter();
    const service = new NoteService(vault);
    const video = buildDemoLibraryData().videos.dSysVid0001;
    video.notePath = "OpenTube/Videos/other.md";
    await expect(service.syncWatchFields(video)).rejects.toThrow();
    expect(vault.files.size).toBe(0);
    const other = "---\nvideo_id: dSysVid0002\nstatus: new\nwatch_later: false\n---\n";
    await vault.create(video.notePath, other);
    await expect(service.syncWatchFields(video)).rejects.toThrow();
    expect(await vault.read(video.notePath)).toBe(other);
  });
});

describe("Direct video notes",()=>{
  it("reuses one path across title changes and a later channel subscription",async()=>{
    const vault = new MemoryVaultAdapter();
    const service = new NoteService(vault);
    const video = buildDemoLibraryData().videos["dSysVid0001"];
    const path = await service.saveDirectNote(video.id,"My idea",DEFAULT_SETTINGS,"First thought");
    expect(await vault.read(path)).not.toContain("published:");
    expect(await service.saveDirectNote(video.id,"New title",DEFAULT_SETTINGS,"Second thought")).toBe(path);
    expect(await service.saveDirectNote(video.id,"",DEFAULT_SETTINGS)).toBe(path);
    const result=await service.createOrUpdateVideoNote(video,undefined,"",DEFAULT_SETTINGS);
    expect(result).toEqual({path,created:false});
    const body=await vault.read(path);
    expect(body).toContain("published: 2026-11-24");
    expect(body).toContain("# My idea");
    expect(body.match(/First thought|Second thought/g)).toEqual(["First thought","Second thought"]);
  });
  it("rejects invalid IDs and never appends to a conflicting file",async()=>{
    const vault=new MemoryVaultAdapter();
    const service=new NoteService(vault);
    await expect(service.saveDirectNote("../not-a-video","",DEFAULT_SETTINGS)).rejects.toThrow();
    const path=await service.saveDirectNote("dSysVid0001","",DEFAULT_SETTINGS);
    await vault.modify(path,"Unrelated content");
    await expect(service.saveDirectNote("dSysVid0001","",DEFAULT_SETTINGS,"test")).rejects.toThrow();
    expect(await vault.read(path)).toBe("Unrelated content");
  });
});

it("keeps a pasted video's quotes with its timestamps and blocks repeat extracts",async()=>{
  const vault=new MemoryVaultAdapter(), notes=new NoteService(vault);
  const id="dSysVid0001";
  const path=await notes.saveDirectNote(id,"Example",DEFAULT_SETTINGS,"My original timestamp");
  const quote="> First caption\n>\n> [Example · 0:12](https://www.youtube.com/watch?v=dSysVid0001&t=12s)";
  const save=()=>notes.saveDirectNote(id,"Example",DEFAULT_SETTINGS,quote,true);
  expect(await save()).toBe(path);
  await expect(save()).rejects.toThrow("already");
  const body=await vault.read(path);
  expect(body).toContain("My original timestamp");
  expect(body.split(quote)).toHaveLength(2);
});
