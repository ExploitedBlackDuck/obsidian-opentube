import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readClippedTranscript } from "../src/services/clipperTranscript";

const markdown = readFileSync(new URL("./fixtures/clipper-youtube.md", import.meta.url), "utf8");
const fields = { source: "https://www.youtube.com/watch?v=OTdemo12345" };

it("reads the unchanged Clipper note and its transcript only", () => {
  assert.deepEqual(readClippedTranscript(markdown, fields, "Synthetic lesson"), {
    id: "OTdemo12345", title: "Synthetic lesson",
    cues: [
      { seconds: 83, text: "First synthetic passage" },
      { seconds: 91, text: "Second synthetic passage" },
    ],
  });
});

it("ignores example timestamps in fenced code and rejects unsupported or conflicting sources", () => {
  const fenced = "```md\n## Transcript\n**1:23** · Example\n```";
  assert.equal(readClippedTranscript(fenced, fields, "Example"), undefined);
  assert.equal(readClippedTranscript(markdown, { source: "https://example.test/watch?v=OTdemo12345" }, "Example"), undefined);
  assert.equal(readClippedTranscript(markdown, { ...fields, url: "https://youtu.be/abcDEF12345" }, "Example"), undefined);
});

const parse = (body: string) => readClippedTranscript(body, fields, "Test");

it("keeps both navigation modes and infers only missing ends", () => {
  const body = readFileSync(new URL("./fixtures/clipper-sections.md", import.meta.url), "utf8");
  const clip = parse(body.replace(/\n/g, "\r\n"));
  assert.deepEqual(clip?.sections, [
    { text: "Introduction", seconds: 0, end: 52 },
    { text: "Network architecture", seconds: 52, end: 195 },
    { text: "Configuration", seconds: 210 },
  ]);
  assert.deepEqual(clip?.cues, [
    { seconds: 0, text: "First sentence." },
    { seconds: 23, text: "Second sentence." },
  ]);
});

it("allows headings alone, including hour timestamps and different range separators", () => {
  const clip = parse("# A (1:00:00 - 1:00:40)\n### B (61:00—62:00) ###\n## C (0:05)\n## D (0:00)");
  assert.deepEqual(clip?.cues, []);
  assert.deepEqual(clip?.sections, [
    { text: "A", seconds: 3600, end: 3640 }, { text: "B", seconds: 3660, end: 3720 },
    { text: "C", seconds: 5 }, { text: "D", seconds: 0 },
  ]);
});

it("keeps scanning after a plain transcript without taking cues from prose", () => {
  const clip = parse(markdown + "\n## Later (2:00)");
  assert.equal(clip?.cues.length, 2);
  assert.equal(clip?.sections?.[0].seconds, 120);
});

it("limits callouts to quoted transcript lines and excludes fenced examples", () => {
  for (const flag of ["+", "-", ""]) {
    const clip = parse([
      "~~~", "## Demo (0:00)", "> [!note]- Transcript", "> **0:02** · Ignore", "~~~",
      "> [!note]" + flag + " Transcript", "> ~~~md", "> **1:00** · Example", "> ~~~",
      "> **1:01** · Keep", "> [!note] Other", "> **1:02** · Other",
      "", "> **1:03** · Unrelated", "**1:04** · Prose",
    ].join("\n"));
    assert.deepEqual(clip?.cues, [{ seconds: 61, text: "Keep" }]);
    assert.equal(clip?.sections, undefined);
  }
  assert.equal(parse("> [!note]+ Transcript\n> No transcript available."), undefined);
});

it("rejects invalid ranges, missing titles, oversized inputs and conflicting sources", () => {
  for (const time of ["1:60", "0:04-0:03", "0:04–0:04", "0:00–1:99", "9999:00:00", "27"]) {
    assert.equal(parse("## Example (" + time + ")"), undefined);
  }
  assert.equal(parse("## (0:01)"), undefined);
  const section = "## Example (0:01)\n";
  assert.equal(parse(section.repeat(5000) + "> [!note]- Transcript\n> **0:20** · Extra"), undefined);
  assert.equal(parse(section + "x".repeat(1000000)), undefined);
  for (const input of [{}, { ...fields, type: "youtube-video" }, { ...fields, url: "https://youtu.be/abcDEF12345" }]) {
    assert.equal(readClippedTranscript(section, input, "Test"), undefined);
  }
});
