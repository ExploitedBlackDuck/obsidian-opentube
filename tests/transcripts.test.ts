import { it } from "node:test";
import { expect } from "expect";
import { buildDemoLibraryData } from "../src/demo/demoData";
import { MemoryVaultAdapter, NoteService } from "../src/services/noteService";
import { DEFAULT_SETTINGS } from "../src/types/models";
import { appendQuote, jump, markdown, matches, parseTranscript, pathFor, quote, readTranscript,
  saveTranscript, searchTranscripts, videoId, type Transcript } from "../src/services/transcripts";

const video = Object.values(buildDemoLibraryData().videos)[0];
const id = video.id;
const doc: Transcript = {id,title:"Public records",cues:parseTranscript("0:00\nOpening\n1:23 Public\n1:25 records\n1:26 Conclusion")};
const other = {...doc,id:"2x_Y-890123",title:"Town hall",cues:parseTranscript("1:02:03 PUBLIC records")};

it("finds a phrase split across captions, across files and after restart", async()=>{
  const vault = new MemoryVaultAdapter();
  for (const item of [doc,other]) await saveTranscript(vault,item);
  const reopened = new MemoryVaultAdapter();
  for (const [path,text] of vault.files) await reopened.create(path,text);
  const results = await searchTranscripts(reopened,"  PUBLIC   records  ");
  expect(results.videos).toBe(2);
  const hit = results.results.find(h=>h.id===id)!;
  expect(hit.first).toBe(1);
  expect(hit.last).toBe(2);
  expect(hit.snippet).toBe("Public records");
  expect(jump(hit.id,hit.cue.start)).toBe("https://www.youtube.com/watch?v="+id+"&t=83s");
  expect(jump(other.id,other.cues[0].start)).toMatch(/&t=3723s$/);
  expect((await searchTranscripts(reopened,"public records",0,()=>true,id)).total).toBe(1);
});

it("keeps exact IDs and creates only canonical source links",()=>{
  expect(videoId("https://youtu.be/"+id+"?si=private")).toBe(id);
  expect(videoId("https://www.youtube.com/watch?v="+other.id+"&list=private")).toBe(other.id);
  expect(()=>videoId("https://example.org/watch?v="+id)).toThrow();
  expect(()=>pathFor("../"+id)).toThrow();
  expect(()=>pathFor(id+" ")).toThrow();
  const edited = readTranscript(pathFor(id),markdown(doc).replace("&t=83s","&t=5s"));
  expect(edited.cues[1].start).toBe(83);
  expect(()=>readTranscript(pathFor(id),markdown(doc).replace(jump(id,83),"https://example.org"))).toThrow();
  expect(()=>readTranscript(pathFor(other.id),markdown(doc))).toThrow();
});

it("parses copied timestamps, fractional captions, voice labels and entities",()=>{
  expect(parseTranscript("\uFEFFWEBVTT\r\nKind: captions\r\nLanguage: en\r\n\r\nNOTE ignore\r\n\r\ncue1\r\n01:23.456 --> 01:26.500 align:start\r\n<v Paul>Hello &amp;\r\n<b>welcome</b></v>"))
    .toEqual([{start:83,text:"Paul: Hello & welcome"}]);
  expect(parseTranscript("1\n00:00:00,750 --> 00:00:01,000\nWelcome")[0].start).toBe(0);
  expect(parseTranscript("1:23\nwrapped\nwords\n[1:25] More")).toEqual([{start:83,text:"wrapped words"},{start:85,text:"More"}]);
  for(const input of ["1:99 Invalid","0:00 --> 0:00\nZero","00:13 --> 00:12\nReverse","a\0b"])
    expect(()=>parseTranscript(input)).toThrow();
  expect(()=>parseTranscript("invalid captions","video.srt")).toThrow();
});

it("keeps untimed passages searchable without inventing a timestamp",()=>{
  const plain = {...doc,cues:parseTranscript("café, 東京\nother words")};
  expect(matches(plain,"cafe\u0301")).toHaveLength(1);
  expect(matches(plain,"東京")).toHaveLength(1);
  expect(markdown(plain)).not.toContain("&t=");
  expect(quote(plain,{first:0,last:0})).not.toContain("&t=");
  expect(readTranscript(pathFor(id),markdown(plain))).toEqual(plain);
});

it("preserves literal text without embedding remote or vault content",()=>{
  const raw = "![image](https://example.org/t) ![[secret]] #tag <img> %% `code` & &#33; $x$";
  const literal = {...doc,title:raw,cues:parseTranscript("1:00 "+raw)};
  const md = markdown(literal);
  expect(readTranscript(pathFor(id),md)).toEqual(literal);
  for(const output of [md,quote(literal,{first:0,last:0})]){
    for(const risk of ["![[","![image]","<img>","%%","`code`","#tag"]) expect(output).not.toContain(risk);
  }
});

it("never overwrites edited files and tolerates missing or broken records",async()=>{
  const vault = new MemoryVaultAdapter();
  expect(await saveTranscript(vault,doc)).toBe(true);
  expect(await saveTranscript(vault,doc)).toBe(false);
  await vault.modify(pathFor(id),"Edited by hand");
  await expect(saveTranscript(vault,doc)).rejects.toThrow();
  expect(await vault.read(pathFor(id))).toBe("Edited by hand");
  await saveTranscript(vault,other);
  const hits = await searchTranscripts(vault,"records");
  expect(hits.skipped).toBe(1);
  expect(hits.results[0].id).toBe(other.id);
  expect((await searchTranscripts(vault,"records",0,()=>false)).results).toHaveLength(0);
});

it("paginates beyond 50 matches and reflects later Markdown edits",async()=>{
  const vault = new MemoryVaultAdapter();
  await saveTranscript(vault,{...doc,cues:Array.from({length:102},(_,i)=>({text:"topic "+i,start:i}))});
  const found = await searchTranscripts(vault,"topic",100);
  expect(found.total).toBe(102);
  expect(found.results.map(h=>h.snippet)).toEqual(["topic 100","topic 101"]);
  await vault.modify(pathFor(id),(await vault.read(pathFor(id))).replace("topic 81","new words"));
  expect((await searchTranscripts(vault,"new words")).total).toBe(1);
});

it("appends an attributed passage once and preserves it after transcript deletion",async()=>{
  const vault = new MemoryVaultAdapter();
  await saveTranscript(vault,doc);
  const note = "Research/Working.md";
  const original = "---\ntags: [test]\n---\n\nPrior thought";
  await vault.create(note,original);
  const block = quote(doc,{first:1,last:2});
  expect(block).toContain("> Public records");
  expect(block).toContain("Public records · 1:23");
  await appendQuote(vault,note,block);
  await expect(appendQuote(vault,note,block)).rejects.toThrow();
  await expect(appendQuote(vault,pathFor(id),block)).rejects.toThrow();
  vault.files.delete(pathFor(id));
  expect((await searchTranscripts(vault,"records")).total).toBe(0);
  expect(await vault.read(note)).toBe(original+"\n\n"+block+"\n");
});

it("keeps prior thoughts in a video note and prevents repeat extraction",async()=>{
  const vault = new MemoryVaultAdapter();
  const service = new NoteService(vault);
  const {path} = await service.createOrUpdateVideoNote(video,undefined,"",DEFAULT_SETTINGS,"Thought");
  const block = quote(doc,{first:1,last:2});
  const save = () => service.createOrUpdateVideoNote({...video,notePath:path},undefined,"",DEFAULT_SETTINGS,block,true);
  await save();
  await expect(save()).rejects.toThrow();
  expect(await vault.read(path)).toContain("Thought");
  expect((await vault.read(path)).split(block)).toHaveLength(2);
});

it("extracts selected words using the first selected caption's time",()=>{
  const range = {first:0,last:3};
  const text = doc.cues.map(c=>c.text).join("\n");
  const from = text.indexOf("records");
  const block = quote(doc,range,{from,to:from+7});
  expect(block).toContain("> records\n");
  expect(block).not.toContain("Conclusion");
  expect(block).toContain("&t=85s");
  expect(quote(doc,range,{from:0,to:0})).toContain("&t=0s");
  expect(()=>quote(doc,range,{from:from-1,to:from})).toThrow();
});

it("accepts vault properties and earlier preview Markdown without indexing unrelated prose", async()=>{
  const vault = new MemoryVaultAdapter();
  const header = "---\ntags: [seminar]\n---\n\n";
  await vault.create(pathFor(id),header+markdown(doc));
  expect((await searchTranscripts(vault,"seminar")).total).toBe(0);
  expect((await searchTranscripts(vault,"public records")).total).toBe(1);
  await vault.modify(pathFor(id),markdown(doc).replace("Opening","Chapter\\_one"));
  expect((await searchTranscripts(vault,"chapter_one")).total).toBe(1);
});

it("finds German phrases across captions and cites the selected line",()=>{
  const doc={id:"sjIaX63-YLE",title:"Lab",cues:parseTranscript("0:12 Labortest für\n0:15 ältere Autos\n1:22 Labortest für ältere Autos")};
  const hits=matches(doc,"FÜR ÄLTERE");
  expect(hits).toEqual([{first:0,last:1},{first:2,last:2}]);
  const from=doc.cues[0].text.length+1;
  expect(quote(doc,hits[0],{from,to:from+6})).toContain("&t=15s");
});
