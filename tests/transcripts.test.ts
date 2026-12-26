import { it } from "node:test";
import { expect } from "expect";
import { buildDemoLibraryData } from "../src/demo/demoData";
import { MemoryVaultAdapter, NoteService } from "../src/services/noteService";
import { DEFAULT_SETTINGS } from "../src/types/models";
import { appendQuote, jump, markdown, matches, parseTranscript, pathFor, quote, readTranscript,
  saveTranscript, searchTranscripts, videoId, type Transcript } from "../src/services/transcripts";
import { TranscriptError } from "../src/services/transcriptError";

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

it("parses a synthetic 1,323-cue WebVTT modeled on MIT automatic captions with single-space rollup lines, inline timing tags, whitespace padding, and empty cues while rejecting invalid blocks and preserving strict SRT",()=>{
  function fmtVtt(msTotal: number): string {
    const ms = msTotal % 1000;
    const totalSec = Math.floor(msTotal / 1000);
    const s = totalSec % 60;
    const m = Math.floor(totalSec / 60) % 60;
    const h = Math.floor(totalSec / 3600);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  }

  const blocks: string[] = [
    "WEBVTT",
    "Kind: captions",
    "Language: en",
    "",
    "00:00:07.940 --> 00:00:12.140 align:start position:0%",
    " ",
    "welcome<00:00:08.320><c> to</c><00:00:08.740><c> MIT</c><00:00:09.120><c.colorE5E5E5> algorithms</c>",
    "",
  ];

  // Add 1,322 additional cues (total 1,323 timing markers) covering YouTube's 2-line rollup transitions,
  // trailing single-space lines, empty cues, tag-only empty cues, and whitespace-padded separators.
  let emptyCueCount = 0;
  for (let idx = 1; idx < 1323; idx += 1) {
    const startMs = 12_140 + idx * 1500;
    const endMs = startMs + (idx % 2 === 1 ? 10 : 1490);
    const timing = `${fmtVtt(startMs)} --> ${fmtVtt(endMs)} align:start position:0%`;
    if (idx % 100 === 0) {
      // Empty cue with single space line or completely blank payload
      emptyCueCount += 1;
      blocks.push(timing, idx % 200 === 0 ? " " : "<00:00:15.000><c> </c>", "");
    } else if (idx % 3 === 1) {
      // Transition cue: text on line 1, single space " " on line 2
      blocks.push(timing, `segment ${idx} rollup`, " ", "");
    } else if (idx % 3 === 2) {
      // Single-space line 1, karaoke inline timestamps on line 2, whitespace-padded separator after
      const midMs = startMs + 400;
      blocks.push(
        `  ${timing}  `,
        " ",
        `segment<${fmtVtt(midMs)}><c> ${idx}</c> active`,
        "   ",
      );
    } else {
      // Two populated rollup lines
      const midMs = startMs + 350;
      blocks.push(
        timing,
        `prior ${idx - 1}`,
        `next<${fmtVtt(midMs)}><c> ${idx}</c>`,
        "",
      );
    }
  }

  const mitAutoVtt = blocks.join("\n");
  expect((mitAutoVtt.match(/-->/g) ?? []).length).toBe(1323);

  const parsed = parseTranscript(mitAutoVtt, "mit_6006.en.vtt");
  expect(parsed.length).toBe(1323 - emptyCueCount);
  expect(parsed[0]).toEqual({ start: 7, text: "welcome to MIT algorithms" });
  expect(parsed[1]).toEqual({ start: 13, text: "segment 1 rollup" });
  expect(parsed[2]).toEqual({ start: 15, text: "segment 2 active" });

  // WebVTT rejects invalid timestamps, comma SRT timestamps, reversed ranges, malformed/orphan blocks, and empty-only files
  expect(() =>
    parseTranscript("WEBVTT\n\n00:00:61.000 --> 00:01:05.000\nInvalid seconds", "bad.vtt"),
  ).toThrow(TranscriptError);
  try {
    parseTranscript("WEBVTT\n\n00:00:61.000 --> 00:01:05.000\nInvalid seconds", "bad.vtt");
  } catch (e) {
    expect((e as TranscriptError).code).toBe("trTime");
  }

  try {
    parseTranscript("WEBVTT\n\n00:00:01,000 --> 00:00:03,000\nComma timestamp in VTT", "bad.vtt");
    throw new Error("expected trTime");
  } catch (e) {
    expect((e as TranscriptError).code).toBe("trTime");
  }

  for (const malformedVtt of [
    "WEBVTTX\n\n00:00:01.000 --> 00:00:02.000\nBad signature",
    "WEBVTT\nUnexpected header line\n\n00:00:01.000 --> 00:00:02.000\nHi",
    "WEBVTT\n\nOrphan block without timing\n\n00:00:01.000 --> 00:00:02.000\nHi",
    "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nFirst\n00:00:02.000 --> 00:00:03.000\nMerged without blank line",
    "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nFirst\n\nSTYLE\n::cue { color: red; }",
  ]) {
    try {
      parseTranscript(malformedVtt, "malformed.vtt");
      throw new Error("expected trTiming for: " + malformedVtt);
    } catch (e) {
      expect(e).toBeInstanceOf(TranscriptError);
      expect((e as TranscriptError).code).toBe("trTiming");
    }
  }

  try {
    parseTranscript("WEBVTT\nKind: captions\n\n00:00:01.000 --> 00:00:03.000\n \n", "empty.vtt");
    throw new Error("expected trUnreadable");
  } catch (e) {
    expect((e as TranscriptError).code).toBe("trUnreadable");
  }

  // Strict SRT remains intact: valid SRT succeeds, while single-space rollup lines, empty cues,
  // WebVTT headers/settings, non-numeric IDs, and dot timestamps in .srt are rejected.
  expect(
    parseTranscript(
      "1\n00:00:01,250 --> 00:00:03,500\nStrict SubRip line\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond line",
      "lecture.srt",
    ),
  ).toEqual([
    { start: 1, text: "Strict SubRip line" },
    { start: 4, text: "Second line" },
  ]);

  for (const invalidSrt of [
    "1\n00:00:01,000 --> 00:00:03,000\n \nSingle space breaks strict SRT",
    "1\n00:00:01,000 --> 00:00:03,000\n\n2\n00:00:03,000 --> 00:00:05,000\nEmpty first cue",
    "WEBVTT\n\n1\n00:00:01,000 --> 00:00:03,000\nWebVTT header in SRT",
    "NOTE comment\n\n1\n00:00:01,000 --> 00:00:03,000\nNOTE in SRT",
    "cue1\n00:00:01,000 --> 00:00:03,000\nNon-numeric cue ID",
    "1\n00:00:01,000 --> 00:00:03,000 align:start\nWebVTT cue settings in SRT",
    "1\n00:00:01.000 --> 00:00:03.000\nDot millisecond separator in SRT",
  ]) {
    expect(() => parseTranscript(invalidSrt, "lecture.srt")).toThrow(TranscriptError);
  }
});
