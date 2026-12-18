import fs from "fs";
import path from "path";
import { describe, it } from "node:test";
import { expect } from "expect";
import { AtomParseError, parseYouTubeAtomFeed } from "../src/network/atomFeedParser";
import { sanitizeText, stripHtmlTags } from "../src/security/sanitizer";

const CH_ID = "UC1234567890abcdefghij12";

describe("YouTube Atom Feed Parser & Sanitization", () => {
  it("parses standard YouTube Atom 1.0 + Media RSS entries accurately", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
      xmlns:media="http://search.yahoo.com/mrss/"
      xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>${CH_ID}</yt:channelId>
  <title>Northstar &amp; Friends</title>
  <entry>
    <id>yt:video:VidAlpha001</id>
    <yt:videoId>VidAlpha001</yt:videoId>
    <yt:channelId>${CH_ID}</yt:channelId>
    <title>Building Safe Parsers &amp; Limiters</title>
    <link rel="alternate" href="https://evil.example.com/redirect?to=phish"/>
    <author><name>Northstar &amp; Friends</name></author>
    <published>2026-11-20T14:30:00+00:00</published>
    <updated>2026-11-21T08:00:00+00:00</updated>
    <media:group>
      <media:thumbnail url="https://i3.ytimg.com/vi/VidAlpha001/hqdefault.jpg" width="480" height="360"/>
      <media:description><![CDATA[Line 1\nLine 2 with <b>HTML</b> & <script>alert(1)</script>]]></media:description>
      <media:community>
        <media:statistics views="42150"/>
      </media:community>
    </media:group>
  </entry>
</feed>`;

    const result = parseYouTubeAtomFeed(xml);
    expect(result.feed.channelId).toBe(CH_ID);
    expect(result.feed.channelTitle).toBe("Northstar & Friends");
    expect(result.feed.entries).toHaveLength(1);

    const entry = result.feed.entries[0];
    expect(entry.videoId).toBe("VidAlpha001");
    expect(entry.url).toBe("https://www.youtube.com/watch?v=VidAlpha001");
    expect(entry.title).toBe("Building Safe Parsers & Limiters");
    expect(entry.thumbnailUrl).toBe("https://i3.ytimg.com/vi/VidAlpha001/hqdefault.jpg");
    expect(entry.description).not.toContain("<script>");
    expect(entry.description).not.toContain("alert(1)");
    expect(entry.description).toContain("Line 1");
    expect(entry.description).toContain("Line 2 with HTML");
    expect(entry.viewCount).toBe(42150);
    expect(entry.publishedAt).toBe("2026-11-20T14:30:00.000Z");
  });

  it("enforces thumbnail privacy toggle (omits thumbnailUrl when includeThumbnails is false)", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>${CH_ID}</yt:channelId>
  <title>Privacy Channel</title>
  <entry>
    <yt:videoId>VidPriv0001</yt:videoId>
    <title>No Remote Thumbnail</title>
    <published>2026-11-22T10:00:00Z</published>
    <media:group>
      <media:thumbnail url="https://i2.ytimg.com/vi/VidPriv0001/hqdefault.jpg"/>
    </media:group>
  </entry>
</feed>`;

    const result = parseYouTubeAtomFeed(xml, { includeThumbnails: false });
    expect(result.feed.entries).toHaveLength(1);
    expect(result.feed.entries[0].thumbnailUrl).toBeUndefined();
  });

  it("sanitizes malicious closed and unclosed HTML tags, rejects untrusted thumbnails, and deduplicates", () => {
    expect(stripHtmlTags('Hello <img src=x onerror="alert(1)"')).toBe("Hello ");
    expect(sanitizeText('Safe title &#60;script src="evil.js"')).toBe("Safe title");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <yt:channelId>${CH_ID}</yt:channelId>
  <title>Test &lt;script&gt;evil()&lt;/script&gt; Channel</title>
  <entry>
    <yt:videoId>VidDup00001</yt:videoId>
    <title>&lt;img src=x onerror=alert(1)&gt;Clean Title\u202E &lt;script src=evil</title>
    <published>2026-11-22T10:00:00Z</published>
    <media:group>
      <media:thumbnail url="https://tracker.evil.com/spy.jpg"/>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>VidDup00001</yt:videoId>
    <title>Duplicate Entry Should Be Skipped</title>
    <published>2026-11-22T10:00:00Z</published>
  </entry>
  <entry>
    <yt:videoId>INVALID_TOO_LONG_ID</yt:videoId>
    <title>Bad Video ID</title>
    <published>2026-11-22T10:00:00Z</published>
  </entry>
</feed>`;

    const result = parseYouTubeAtomFeed(xml);
    expect(result.feed.channelTitle).toBe("Test Channel");
    expect(result.feed.entries).toHaveLength(1);
    expect(result.duplicateEntriesSkipped).toBe(1);
    expect(result.invalidEntriesSkipped).toBe(1);

    const entry = result.feed.entries[0];
    expect(entry.title).toBe("Clean Title");
    expect(entry.thumbnailUrl).toBe("https://i.ytimg.com/vi/VidDup00001/hqdefault.jpg");
  });

  it("verifies zero raw innerHTML usage across all src/ modules", () => {
    const srcRoot = path.resolve(__dirname, "..", "src");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name.endsWith(".ts")) out.push(full);
      }
      return out;
    };

    for (const file of walk(srcRoot)) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toMatch(/\.innerHTML\s*=/);
      expect(content).not.toMatch(/outerHTML\s*=/);
      expect(content).not.toMatch(/insertAdjacentHTML/);
    }
  });

  it("throws AtomParseError for malformed or non-Atom HTML payloads", () => {
    expect(() => parseYouTubeAtomFeed("")).toThrow(AtomParseError);
    expect(() => parseYouTubeAtomFeed("<html><body>502 Bad Gateway</body></html>")).toThrow(
      AtomParseError,
    );
  });
});

it("rejects a feed from a different channel",()=>{
  expect(()=>parseYouTubeAtomFeed("<feed><yt:channelId>UCdemoSystemsLab00000001</yt:channelId></feed>",{fallbackChannelId:"UCdemoSystemsLab00000002"})).toThrow(/does not match/);
});
