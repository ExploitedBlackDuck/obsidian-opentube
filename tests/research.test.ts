import { it } from "node:test";
import { expect } from "expect";
import { Research,citation,renderTranscript,transcriptPath } from "../src/services/research";
import { MemoryVaultAdapter } from "../src/services/noteService";
import { buildDemoLibraryData } from "../src/demo/demoData";

const video=Object.values(buildDemoLibraryData().videos)[0];
it("converts VTT, SRT and copied captions into portable time links",()=>{
  for(const text of ["WEBVTT\n\n01:23.100 --> 01:25.500 align:start\nPacket loss",
    "1\r\n00:01:23,000 --> 00:01:25,000\r\nPacket loss","1:23\nPacket loss","[1:23] Packet loss"])
    expect(renderTranscript(video,text)).toContain("&t=83s) Packet loss");
});
it("blocks broken input and treats imported embeds as text",()=>{
  for (const raw of ["","WEBVTT","x --> y\nOops","00:03.000 --> 00:02.200\nx","x".repeat(2000001)])
    expect(()=>renderTranscript(video,raw)).toThrow();
  const result=renderTranscript(video,"![[private]] ![tracking](https://example.com) <iframe>");
  for(const fragment of ["![[","![tracking]","<iframe>"]) expect(result).not.toContain(fragment);
  expect(()=>transcriptPath("../private")).toThrow();
});
it("searches only saved transcripts, allows cancellation and refuses overwrite",async()=>{
  const vault=new MemoryVaultAdapter(), research=new Research(vault);
  await vault.create("Personal.md","- packet loss");
  await research.save(video,"1:23 Packet loss");
  await research.save({...video,id:"22222222222"},"Packet loss");
  await expect(research.save(video,"Overwrite")).rejects.toThrow();
  expect(await research.search("PACKET",()=>false)).toHaveLength(2);
  expect(await research.search("loss",()=>true)).toHaveLength(0);
});
it("accepts a single citation key",()=>{
  expect(citation("@smith2026","pandoc")).toBe("[@smith2026]");
  expect(citation("smith2026","bare")).toBe("@smith2026");
  expect(()=>citation("bad](https://example.com)","bare")).toThrow();
});
it("keeps the source link when a transcript is edited and limits search results",async()=>{
  const vault=new MemoryVaultAdapter(), research=new Research(vault);
  const path=await research.save(video,"0:01 Sound\n".repeat(60));
  await vault.process(path,text=>text.replace("v="+video.id+"&t=1s","v=AAAAAAAAAAA&t=999s"));
  const hits=await research.search("sound",()=>false);
  expect(hits).toHaveLength(50);
  expect(hits[0].url).toBe("https://www.youtube.com/watch?v="+video.id+"&t=1s");
  expect(hits[0].entry).toContain(hits[0].url);
});
