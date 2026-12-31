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
