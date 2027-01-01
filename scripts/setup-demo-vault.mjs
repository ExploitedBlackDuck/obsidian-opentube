import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const demoVaultDir = path.join(rootDir, "demo-vault");
const obsidianDir = path.join(demoVaultDir, ".obsidian");
const { id: pluginId } = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
const pluginDir = path.join(obsidianDir, "plugins", pluginId);
const videosDir = path.join(demoVaultDir, "OpenTube", "Videos");
const openMarksDir = path.join(demoVaultDir, "OpenMarks");

// Ensure clean directories
for (const dir of [pluginDir, videosDir, openMarksDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

// 1. Copy compiled plugin artifacts into disposable demo vault
for (const file of ["main.js", "manifest.json", "styles.css"]) {
  const src = path.join(rootDir, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing build artifact: ${src}. Run npm run build first.`);
  }
  fs.copyFileSync(src, path.join(pluginDir, file));
}

// 2. Configure Obsidian vault settings to enable OpenTube automatically
fs.writeFileSync(
  path.join(obsidianDir, "community-plugins.json"),
  JSON.stringify([pluginId], null, 2) + "\n",
);

fs.writeFileSync(
  path.join(obsidianDir, "app.json"),
  JSON.stringify(
    {
      alwaysUpdateLinks: true,
      showLineNumber: true,
      strictLineBreaks: false,
    },
    null,
    2,
  ) + "\n",
);

fs.writeFileSync(
  path.join(obsidianDir, "appearance.json"),
  JSON.stringify(
    {
      theme: "obsidian",
      accentColor: "",
    },
    null,
    2,
  ) + "\n",
);

// Workspace layout opens Welcome.md and OpenTube dashboard on launch
fs.writeFileSync(
  path.join(obsidianDir, "workspace.json"),
  JSON.stringify(
    {
      main: {
        id: "main-split",
        type: "split",
        children: [
          {
            id: "main-tabs",
            type: "tabs",
            children: [
              {
                id: "opentube-leaf",
                type: "leaf",
                state: {
                  type: "opentube-clipper-beta-dashboard-view",
                  state: {},
                },
              },
              {
                id: "welcome-leaf",
                type: "leaf",
                state: {
                  type: "markdown",
                  state: {
                    file: "Welcome to OpenTube Demo.md",
                    mode: "preview",
                  },
                },
              },
            ],
            currentTab: 0,
          },
        ],
        direction: "vertical",
      },
      left: {
        id: "left-sidebar",
        type: "split",
        children: [
          {
            id: "left-tabs",
            type: "tabs",
            children: [
              {
                id: "file-explorer-leaf",
                type: "leaf",
                state: { type: "file-explorer", state: {} },
              },
            ],
          },
        ],
        direction: "horizontal",
        width: 260,
      },
      right: {
        id: "right-sidebar",
        type: "split",
        children: [],
        direction: "horizontal",
        width: 260,
        collapsed: true,
      },
      active: "opentube-leaf",
      lastOpenFiles: [
        "Welcome to OpenTube Demo.md",
        "OpenTube/OpenTube Videos.base",
      ],
    },
    null,
    2,
  ) + "\n",
);

// 3. Seed realistic demo plugin data.json (matches src/demo/demoData.ts)
const referenceIso = "2026-11-24T12:00:00.000Z";
const demoData = {
  schemaVersion: 1,
  settings: {
    autoRefreshEnabled: false,
    refreshIntervalMinutes: 30,
    refreshOnStartup: false,
    maxConcurrentRequests: 3,
    minHostRequestIntervalMs: 350,
    requestTimeoutMs: 15000,
    loadRemoteThumbnails: false,
    defaultViewMode: "grid",
    defaultSortOrder: "newest",
    excludeShortsByDefault: false,
    notesFolder: "OpenTube/Videos",
    basesFilePath: "OpenTube/OpenTube Videos.base",
    includeDescriptionInNote: true,
    openMarksEnabled: true,
    openMarksMode: "auto",
    openMarksFolder: "OpenMarks",
    openMarksTag: "openmarks",
  },
  lastGlobalRefreshAt: referenceIso,
  collections: {
    col_eng: {
      id: "col_eng",
      name: "Engineering",
      parentId: null,
      sortOrder: 0,
      collapsed: false,
      createdAt: "2026-10-01T10:00:00.000Z",
    },
    col_sys: {
      id: "col_sys",
      name: "Systems & Compilers",
      parentId: "col_eng",
      sortOrder: 0,
      collapsed: false,
      createdAt: "2026-10-01T10:05:00.000Z",
    },
    col_local: {
      id: "col_local",
      name: "Local-First Software",
      parentId: "col_eng",
      sortOrder: 1,
      collapsed: false,
      createdAt: "2026-10-01T10:10:00.000Z",
    },
    col_sci: {
      id: "col_sci",
      name: "Science & Design",
      parentId: null,
      sortOrder: 1,
      collapsed: false,
      createdAt: "2026-10-02T09:00:00.000Z",
    },
  },
  channels: {
    UCdemoSystemsLab00000001: {
      id: "UCdemoSystemsLab00000001",
      title: "Northstar Systems Lab (Demo)",
      handle: "@NorthstarSystemsDemo",
      url: "https://www.youtube.com/channel/UCdemoSystemsLab00000001",
      feedUrl: "https://www.youtube.com/feeds/videos.xml?playlist_id=UULFdemoSystemsLab00000001",
      excludeShorts: true,
      collectionId: "col_sys",
      addedAt: "2026-10-05T12:00:00.000Z",
      lastRefreshedAt: referenceIso,
      lastSuccessfulRefreshAt: referenceIso,
      consecutiveFailures: 0,
      cachedFeed: {
        fetchedAt: referenceIso,
        feedTitle: "Northstar Systems Lab (Demo)",
        entryCount: 3,
        videoIds: ["dSysVid0001", "dSysVid0002", "dSysVid0003"],
      },
    },
    UCdemoLocalFirst00000002: {
      id: "UCdemoLocalFirst00000002",
      title: "VaultCraft Studio (Demo)",
      handle: "@VaultCraftDemo",
      url: "https://www.youtube.com/channel/UCdemoLocalFirst00000002",
      feedUrl: "https://www.youtube.com/feeds/videos.xml?channel_id=UCdemoLocalFirst00000002",
      excludeShorts: false,
      collectionId: "col_local",
      addedAt: "2026-10-06T12:00:00.000Z",
      lastRefreshedAt: referenceIso,
      lastSuccessfulRefreshAt: referenceIso,
      consecutiveFailures: 0,
      cachedFeed: {
        fetchedAt: referenceIso,
        feedTitle: "VaultCraft Studio (Demo)",
        entryCount: 3,
        videoIds: ["dLocVid0001", "dLocVid0002", "dLocVid0003"],
      },
    },
    UCdemoOpticsField0000003: {
      id: "UCdemoOpticsField0000003",
      title: "Field Notes in Optics (Demo)",
      handle: "@OpticsFieldDemo",
      url: "https://www.youtube.com/channel/UCdemoOpticsField0000003",
      feedUrl: "https://www.youtube.com/feeds/videos.xml?channel_id=UCdemoOpticsField0000003",
      excludeShorts: false,
      collectionId: "col_sci",
      addedAt: "2026-10-10T12:00:00.000Z",
      lastRefreshedAt: referenceIso,
      lastSuccessfulRefreshAt: "2026-11-23T18:00:00.000Z",
      lastError: "Simulated feed timeout (cached videos preserved)",
      consecutiveFailures: 1,
      cachedFeed: {
        fetchedAt: "2026-11-23T18:00:00.000Z",
        feedTitle: "Field Notes in Optics (Demo)",
        entryCount: 2,
        videoIds: ["dOptVid0001", "dOptVid0002"],
      },
    },
    UCdemoWorkshopLog0000004: {
      id: "UCdemoWorkshopLog0000004",
      title: "Analog Bench Archive (Demo)",
      handle: "@AnalogBenchDemo",
      url: "https://www.youtube.com/channel/UCdemoWorkshopLog0000004",
      feedUrl: "https://www.youtube.com/feeds/videos.xml?channel_id=UCdemoWorkshopLog0000004",
      excludeShorts: false,
      collectionId: null,
      addedAt: "2026-10-12T12:00:00.000Z",
      lastRefreshedAt: referenceIso,
      lastSuccessfulRefreshAt: referenceIso,
      consecutiveFailures: 0,
      cachedFeed: {
        fetchedAt: referenceIso,
        feedTitle: "Analog Bench Archive (Demo)",
        entryCount: 2,
        videoIds: ["dAnaVid0001", "dAnaVid0002"],
      },
    },
  },
  videos: {
    dSysVid0001: {
      id: "dSysVid0001",
      channelId: "UCdemoSystemsLab00000001",
      channelTitle: "Northstar Systems Lab (Demo)",
      title: "Designing Lock-Free Ring Buffers from First Principles",
      url: "https://www.youtube.com/watch?v=dSysVid0001",
      thumbnailUrl: "https://i.ytimg.com/vi/dSysVid0001/hqdefault.jpg",
      description: "Walkthrough of acquire/release memory ordering, cache-line padding, and deterministic stress tests for single-producer single-consumer queues.",
      publishedAt: "2026-11-24T09:15:00.000Z",
      discoveredAt: referenceIso,
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "new",
      watchLater: true,
      watchLaterAddedAt: referenceIso,
    },
    dSysVid0002: {
      id: "dSysVid0002",
      channelId: "UCdemoSystemsLab00000001",
      channelTitle: "Northstar Systems Lab (Demo)",
      title: "Structured Concurrency and Bounded Rate Limiters in TypeScript",
      url: "https://www.youtube.com/watch?v=dSysVid0002",
      thumbnailUrl: "https://i.ytimg.com/vi/dSysVid0002/hqdefault.jpg",
      description: "How to build predictable per-host schedulers and graceful retry policies without starving interactive UI threads.",
      publishedAt: "2026-11-21T16:30:00.000Z",
      discoveredAt: "2026-11-21T17:00:00.000Z",
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "watching",
      watchLater: false,
      statusUpdatedAt: "2026-11-22T20:10:00.000Z",
      lastOpenedAt: "2026-11-22T20:00:00.000Z",
      notePath: "OpenTube/Videos/2026-11-21 - Structured Concurrency and Bounded Rate Limiters in TypeScript (dSysVid0002).md",
    },
    dSysVid0003: {
      id: "dSysVid0003",
      channelId: "UCdemoSystemsLab00000001",
      channelTitle: "Northstar Systems Lab (Demo)",
      title: "Anatomy of Atomic File Writes and Crash-Safe Local Stores",
      url: "https://www.youtube.com/watch?v=dSysVid0003",
      thumbnailUrl: "https://i.ytimg.com/vi/dSysVid0003/hqdefault.jpg",
      description: "Practical patterns for schema versioning, serialized writes, and safe data migration in desktop apps.",
      publishedAt: "2026-11-12T14:00:00.000Z",
      discoveredAt: "2026-11-12T15:00:00.000Z",
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "watched",
      watchLater: false,
      statusUpdatedAt: "2026-11-14T19:00:00.000Z",
      savedToOpenMarks: true,
      openMarksRef: "OpenMarks/Anatomy of Atomic File Writes and Crash-Safe Local Stores (dSysVid0003).md",
    },
    dSysVid0000: {
      id: "dSysVid0000",
      channelId: "UCdemoSystemsLab00000001",
      channelTitle: "Northstar Systems Lab (Demo)",
      title: "Zero-Copy Parsers for Untrusted XML and Syndication Feeds",
      url: "https://www.youtube.com/watch?v=dSysVid0000",
      thumbnailUrl: "https://i.ytimg.com/vi/dSysVid0000/hqdefault.jpg",
      description: "Older video that has aged out of the 15-item Atom feed but remains preserved locally with its Watched status intact.",
      publishedAt: "2026-09-18T11:00:00.000Z",
      discoveredAt: "2026-09-18T12:00:00.000Z",
      lastSeenInFeedAt: "2026-10-20T12:00:00.000Z",
      inLatestFeed: false,
      watchStatus: "watched",
      watchLater: false,
      statusUpdatedAt: "2026-09-20T18:00:00.000Z",
    },
    dLocVid0001: {
      id: "dLocVid0001",
      channelId: "UCdemoLocalFirst00000002",
      channelTitle: "VaultCraft Studio (Demo)",
      title: "Obsidian Bases Schema Patterns for Research Libraries",
      url: "https://www.youtube.com/watch?v=dLocVid0001",
      thumbnailUrl: "https://i.ytimg.com/vi/dLocVid0001/hqdefault.jpg",
      description: "Designing clean YAML frontmatter properties (dates, checkboxes, lists) so Markdown notes work seamlessly inside Obsidian Bases views.",
      publishedAt: "2026-11-24T06:45:00.000Z",
      discoveredAt: referenceIso,
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "new",
      watchLater: true,
      watchLaterAddedAt: referenceIso,
      notePath: "OpenTube/Videos/2026-11-24 - Obsidian Bases Schema Patterns for Research Libraries (dLocVid0001).md",
    },
    dLocVid0002: {
      id: "dLocVid0002",
      channelId: "UCdemoLocalFirst00000002",
      channelTitle: "VaultCraft Studio (Demo)",
      title: "Keyboard-First Triage Workflows for Information Diet Control",
      url: "https://www.youtube.com/watch?v=dLocVid0002",
      thumbnailUrl: "https://i.ytimg.com/vi/dLocVid0002/hqdefault.jpg",
      description: "Escaping algorithmic feeds by moving subscriptions into local queues with intentional Watch Later curation.",
      publishedAt: "2026-11-19T18:00:00.000Z",
      discoveredAt: "2026-11-19T18:30:00.000Z",
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "unwatched",
      watchLater: false,
    },
    dLocVid0003: {
      id: "dLocVid0003",
      channelId: "UCdemoLocalFirst00000002",
      channelTitle: "VaultCraft Studio (Demo)",
      title: "Interoperable Bookmarking Between Plain-Text Vaults",
      url: "https://www.youtube.com/watch?v=dLocVid0003",
      thumbnailUrl: "https://i.ytimg.com/vi/dLocVid0003/hqdefault.jpg",
      description: "URL canonicalization strategies to prevent duplicate links across local knowledge tools.",
      publishedAt: "2026-11-05T13:20:00.000Z",
      discoveredAt: "2026-11-05T14:00:00.000Z",
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "watched",
      watchLater: false,
      statusUpdatedAt: "2026-11-08T09:00:00.000Z",
    },
    dOptVid0001: {
      id: "dOptVid0001",
      channelId: "UCdemoOpticsField0000003",
      channelTitle: "Field Notes in Optics (Demo)",
      title: "Why Schlieren Photography Makes Invisible Airflow Visible",
      url: "https://www.youtube.com/watch?v=dOptVid0001",
      thumbnailUrl: "https://i.ytimg.com/vi/dOptVid0001/hqdefault.jpg",
      description: "Building a single-mirror parabolic Schlieren bench to observe thermal plumes and acoustic waves.",
      publishedAt: "2026-11-23T15:00:00.000Z",
      discoveredAt: "2026-11-23T18:00:00.000Z",
      lastSeenInFeedAt: "2026-11-23T18:00:00.000Z",
      inLatestFeed: true,
      watchStatus: "new",
      watchLater: false,
    },
    dOptVid0002: {
      id: "dOptVid0002",
      channelId: "UCdemoOpticsField0000003",
      channelTitle: "Field Notes in Optics (Demo)",
      title: "Diffraction Gratings, Spectrometers, and Color Calibration",
      url: "https://www.youtube.com/watch?v=dOptVid0002",
      thumbnailUrl: "https://i.ytimg.com/vi/dOptVid0002/hqdefault.jpg",
      description: "Measuring spectral power distributions of studio LEDs using an open-source slit spectrometer.",
      publishedAt: "2026-10-28T17:10:00.000Z",
      discoveredAt: "2026-10-28T18:00:00.000Z",
      lastSeenInFeedAt: "2026-11-23T18:00:00.000Z",
      inLatestFeed: true,
      watchStatus: "unwatched",
      watchLater: true,
      watchLaterAddedAt: "2026-11-01T10:00:00.000Z",
    },
    dAnaVid0001: {
      id: "dAnaVid0001",
      channelId: "UCdemoWorkshopLog0000004",
      channelTitle: "Analog Bench Archive (Demo)",
      title: "Restoring a 1978 Dual-Trace Oscilloscope Power Rail",
      url: "https://www.youtube.com/watch?v=dAnaVid0001",
      thumbnailUrl: "https://i.ytimg.com/vi/dAnaVid0001/hqdefault.jpg",
      description: "Diagnosing ripple on the -15V reference rail, recapping filter cans, and verifying sweep linearity.",
      publishedAt: "2026-11-22T11:30:00.000Z",
      discoveredAt: "2026-11-22T12:00:00.000Z",
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "unwatched",
      watchLater: false,
    },
    dAnaVid0002: {
      id: "dAnaVid0002",
      channelId: "UCdemoWorkshopLog0000004",
      channelTitle: "Analog Bench Archive (Demo)",
      title: "Precision Soldering Techniques for Fine-Pitch SMD Connectors",
      url: "https://www.youtube.com/watch?v=dAnaVid0002",
      thumbnailUrl: "https://i.ytimg.com/vi/dAnaVid0002/hqdefault.jpg",
      description: "Flux selection, drag-soldering tips, and microscope inspection workflows.",
      publishedAt: "2026-10-15T10:00:00.000Z",
      discoveredAt: "2026-10-15T11:00:00.000Z",
      lastSeenInFeedAt: referenceIso,
      inLatestFeed: true,
      watchStatus: "watched",
      watchLater: false,
      statusUpdatedAt: "2026-10-16T21:00:00.000Z",
    },
  },
};

fs.writeFileSync(
  path.join(pluginDir, "data.json"),
  JSON.stringify(demoData, null, 2) + "\n",
);

// 4. Create sample Obsidian Bases file & sample Bases-compatible video notes
const baseYaml = `filters:
  and:
    - file.hasTag("opentube")
    - file.inFolder("OpenTube/Videos")
    - type == "youtube-video"
properties:
  note.title:
    displayName: "Title"
  note.channel:
    displayName: "Channel"
  note.published:
    displayName: "Published"
  note.status:
    displayName: "Status"
  note.watch_later:
    displayName: "Watch Later"
  note.collection:
    displayName: "Collection"
  note.url:
    displayName: "YouTube URL"
views:
  - type: table
    name: "Unwatched Queue"
    filters:
      and:
        - status != "watched"
    order:
      - note.published
      - note.title
      - note.channel
      - note.status
      - note.watch_later
      - note.collection
      - note.url
  - type: table
    name: "Watch Later"
    filters:
      and:
        - watch_later == true
    order:
      - note.published
      - note.title
      - note.channel
      - note.status
      - note.url
  - type: table
    name: "Watched History"
    filters:
      and:
        - status == "watched"
    order:
      - note.published
      - note.title
      - note.channel
      - note.collection
      - note.url
  - type: table
    name: "All Videos"
    order:
      - note.published
      - note.title
      - note.channel
      - note.status
      - note.watch_later
      - note.collection
      - note.url
`;

fs.writeFileSync(
  path.join(demoVaultDir, "OpenTube", "OpenTube Videos.base"),
  baseYaml,
);

fs.writeFileSync(
  path.join(
    videosDir,
    "2026-11-24 - Obsidian Bases Schema Patterns for Research Libraries (dLocVid0001).md",
  ),
  `---
type: youtube-video
video_id: "dLocVid0001"
title: "Obsidian Bases Schema Patterns for Research Libraries"
channel: "VaultCraft Studio (Demo)"
channel_id: "UCdemoLocalFirst00000002"
url: "https://www.youtube.com/watch?v=dLocVid0001"
thumbnail: "https://i.ytimg.com/vi/dLocVid0001/hqdefault.jpg"
published: 2026-11-24
published_at: "2026-11-24T06:45:00.000Z"
status: new
watch_later: true
collection: "Engineering/Local-First Software"
tags:
  - opentube
  - youtube
  - opentube/engineering/local-first-software
---

# Obsidian Bases Schema Patterns for Research Libraries

- **Channel**: VaultCraft Studio (Demo)
- **Published**: 2026-11-24
- **Watch on YouTube**: [Open video](https://www.youtube.com/watch?v=dLocVid0001)

## Video Description

> Designing clean YAML frontmatter properties (dates, checkboxes, lists) so Markdown notes work seamlessly inside Obsidian Bases views.

## Personal Notes

- Use consistent snake_case frontmatter keys across all video notes.
- Open \`OpenTube/OpenTube Videos.base\` to verify table filtering by \`status\` and \`watch_later\`.
`,
);

fs.writeFileSync(
  path.join(
    videosDir,
    "2026-11-21 - Structured Concurrency and Bounded Rate Limiters in TypeScript (dSysVid0002).md",
  ),
  `---
type: youtube-video
video_id: "dSysVid0002"
title: "Structured Concurrency and Bounded Rate Limiters in TypeScript"
channel: "Northstar Systems Lab (Demo)"
channel_id: "UCdemoSystemsLab00000001"
url: "https://www.youtube.com/watch?v=dSysVid0002"
thumbnail: "https://i.ytimg.com/vi/dSysVid0002/hqdefault.jpg"
published: 2026-11-21
published_at: "2026-11-21T16:30:00.000Z"
status: watching
watch_later: false
collection: "Engineering/Systems & Compilers"
tags:
  - opentube
  - youtube
  - opentube/engineering/systems-compilers
---

# Structured Concurrency and Bounded Rate Limiters in TypeScript

- **Channel**: Northstar Systems Lab (Demo)
- **Published**: 2026-11-21
- **Watch on YouTube**: [Open video](https://www.youtube.com/watch?v=dSysVid0002)

## Personal Notes

- Paused at 18:40 — revisit the token-bucket comparison section.
`,
);

fs.writeFileSync(
  path.join(
    openMarksDir,
    "Anatomy of Atomic File Writes and Crash-Safe Local Stores (dSysVid0003).md",
  ),
  `---
type: bookmark
title: "Anatomy of Atomic File Writes and Crash-Safe Local Stores"
url: "https://www.youtube.com/watch?v=dSysVid0003"
source: youtube
channel: "Northstar Systems Lab (Demo)"
video_id: "dSysVid0003"
published: 2026-11-12
saved_at: "2026-11-14T19:05:00.000Z"
tags:
  - openmarks
  - youtube
  - engineering/systems-compilers
---

# Anatomy of Atomic File Writes and Crash-Safe Local Stores

- **URL**: [https://www.youtube.com/watch?v=dSysVid0003](https://www.youtube.com/watch?v=dSysVid0003)
- **Channel**: Northstar Systems Lab (Demo)
- **Saved from**: OpenTube
`,
);

fs.writeFileSync(
  path.join(demoVaultDir, "Welcome to OpenTube Demo.md"),
  `# Welcome to the OpenTube Demonstration Vault

This disposable vault has **OpenTube v${JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8")).version}** pre-installed and pre-populated with clearly labeled **fictional demonstration channels and videos** so you can explore every workflow safely offline.

## Quick Tour

1. **OpenTube Dashboard**: Click the play-circle ribbon icon (or use \`Cmd + P\` -> *OpenTube: Open dashboard*).
2. **Nested Collections**: Expand **Engineering** in the sidebar to see **Systems & Compilers** and **Local-First Software** with rolled-up **New** counts.
3. **Viewing Statuses**: Try pressing \`j\`/\`k\` to navigate, \`w\` to toggle Watched, \`p\` for Watching, \`l\` for Watch Later, and \`v\` to switch between **Thumbnail Grid** and **Compact List**.
4. **Graceful Feed Errors**: Notice *Field Notes in Optics (Demo)* shows a cached-fallback warning badge while preserving its discovered videos.
5. **Archived Local History**: Under *Watched History*, notice *Zero-Copy Parsers for Untrusted XML* is tagged **Archived** — demonstrating that videos remain preserved locally after dropping off YouTube's 15-item Atom feed.
6. **Obsidian Bases**: Open [[OpenTube/OpenTube Videos.base]] to view the Bases-compatible video notes in \`OpenTube/Videos/\`.
7. **OpenMarks Integration**: Check \`OpenMarks/\` to see a deduplicated saved video link.
8. **Live YouTube Feeds**: To test live public feeds, click **+ Channel** and enter any public YouTube channel URL, \`UC...\` ID, or \`@handle\`, and enable **Load remote thumbnails** in **Settings -> OpenTube**.
`,
);

console.log(`Demo vault prepared successfully at ${demoVaultDir}`);
