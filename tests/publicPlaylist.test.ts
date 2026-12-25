import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  fetchPublicPlaylist,
  PlaylistImportError,
} from "../src/network/publicPlaylist";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";

const PL_ID = "PL" + "p".repeat(32);
const PL_OTHER = "PL" + "z".repeat(32);
const CH_ID = "UC" + "c".repeat(22);
const PLAYLIST_URL = `https://www.youtube.com/playlist?list=${PL_ID}`;
const BROWSE_URL = "https://www.youtube.com/youtubei/v1/browse";
const WEB_VERSION = "2.20261223.01.00";

function videoId(n: number): string {
  return `les${String(n).padStart(8, "0")}`;
}

interface LessonSpec {
  id: string | null;
  title: string;
  playable?: boolean;
  displayIndex?: string;
  watchIndex?: number;
  playlistId?: string;
  watchVideoId?: string;
  omitWatchEndpoint?: boolean;
}

function makeVideoRenderer(spec: LessonSpec): Record<string, unknown> {
  const renderer: Record<string, unknown> = {
    title: { runs: [{ text: spec.title }] },
  };
  if (spec.id !== null) {
    renderer.videoId = spec.id;
  }
  if (spec.playable !== undefined) {
    renderer.isPlayable = spec.playable;
  }
  if (spec.displayIndex !== undefined) {
    renderer.index = { simpleText: spec.displayIndex };
  }
  if (spec.id !== null && spec.playable !== false && !spec.omitWatchEndpoint) {
    renderer.navigationEndpoint = {
      watchEndpoint: {
        videoId: spec.watchVideoId ?? spec.id,
        playlistId: spec.playlistId ?? PL_ID,
        ...(spec.watchIndex !== undefined ? { index: spec.watchIndex } : {}),
      },
    };
  }
  return { playlistVideoRenderer: renderer };
}

function makeLockupVideo(opts: {
  id: string;
  title: string;
  playlistId?: string;
  index?: number;
  omitWatch?: boolean;
  contentType?: string;
}): Record<string, unknown> {
  return {
    lockupViewModel: {
      contentType: opts.contentType ?? "LOCKUP_CONTENT_TYPE_VIDEO",
      contentId: opts.id,
      metadata: {
        lockupMetadataViewModel: {
          title: { content: opts.title },
        },
      },
      ...(opts.omitWatch
        ? {}
        : {
            rendererContext: {
              commandContext: {
                onTap: {
                  innertubeCommand: {
                    watchEndpoint: {
                      videoId: opts.id,
                      ...(opts.playlistId !== undefined ? { playlistId: opts.playlistId } : {}),
                      ...(opts.index !== undefined ? { index: opts.index } : {}),
                    },
                  },
                },
              },
            },
          }),
    },
  };
}

function makeContinuationItem(
  token: string,
  useExecutorWrapper = false,
): Record<string, unknown> {
  return {
    continuationItemRenderer: {
      continuationEndpoint: useExecutorWrapper
        ? {
            commandExecutorCommand: {
              commands: [{ continuationCommand: { token } }],
            },
          }
        : {
            continuationCommand: { token },
          },
    },
  };
}

function wrapInitialHtml(
  initialData: Record<string, unknown>,
  clientVersion = WEB_VERSION,
): string {
  return [
    "<!doctype html><html><head>",
    `<script>ytcfg.set({"INNERTUBE_CLIENT_NAME":"WEB","INNERTUBE_CLIENT_VERSION":"${clientVersion}"});</script>`,
    "</head><body>",
    `<script nonce="abc">var ytInitialData = ${JSON.stringify(initialData)};</script>`,
    "</body></html>",
  ].join("");
}

function buildPlaylistInitialData(opts: {
  playlistId?: string;
  title?: string;
  totalCountText?: string;
  items: Record<string, unknown>[];
  targetId?: string;
  extraTabs?: Record<string, unknown>[];
  extraSections?: Record<string, unknown>[];
  alerts?: Record<string, unknown>[];
}): Record<string, unknown> {
  const pid = opts.playlistId ?? PL_ID;
  return {
    header: {
      playlistHeaderRenderer: {
        playlistId: pid,
        title: { simpleText: opts.title ?? "Distributed Systems Lecture Series" },
        ...(opts.totalCountText !== undefined
          ? { numVideosText: { runs: [{ text: opts.totalCountText }] } }
          : {}),
      },
    },
    metadata: {
      playlistMetadataRenderer: {
        title: opts.title ?? "Distributed Systems Lecture Series",
      },
    },
    microformat: {
      microformatDataRenderer: {
        urlCanonical: `https://www.youtube.com/playlist?list=${pid}`,
        title: opts.title ?? "Distributed Systems Lecture Series",
      },
    },
    ...(opts.alerts ? { alerts: opts.alerts } : {}),
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          ...(opts.extraTabs ?? []),
          {
            tabRenderer: {
              selected: true,
              endpoint: { browseEndpoint: { browseId: `VL${pid}` } },
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            playlistVideoListRenderer: {
                              playlistId: pid,
                              targetId: opts.targetId ?? pid,
                              contents: opts.items,
                            },
                          },
                        ],
                      },
                    },
                    ...(opts.extraSections ?? []),
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
}

function buildBrowseContinuationResponse(
  items: Record<string, unknown>[],
  targetId = PL_ID,
  extra?: Record<string, unknown>,
): string {
  return JSON.stringify({
    ...extra,
    onResponseReceivedActions: [
      {
        appendContinuationItemsAction: {
          targetId,
          continuationItems: items,
        },
      },
    ],
  });
}

describe("fetchPublicPlaylist", () => {
  for (const size of [15, 16, 101]) {
    it(`imports ${size} ordered lessons across public pages without a key while preserving repeats and unavailable slots`, async () => {
      const pageSize = 50;
      const allLessons: LessonSpec[] = Array.from({ length: size }, (_, i) => {
        if (i === 1) {
          return {
            id: videoId(9001),
            title: "[Private video]",
            playable: false,
          };
        }
        if (i === 4) {
          return {
            id: null,
            title: "Deleted lecture",
            playable: false,
          };
        }
        const repeated = i % 50;
        const trickyTitle =
          i === 0 ? "Lecture 1 </script>; {intro}" : `Lecture ${i + 1}`;
        return {
          id: videoId(repeated),
          title: trickyTitle,
          playable: true,
          displayIndex: String(i + 1),
          watchIndex: i,
        };
      });

      const calls: Array<{ url: string; body?: string }> = [];
      const controller = new AbortController();

      const course = await fetchPublicPlaylist(
        `https://m.youtube.com/watch?v=${videoId(0)}&list=${PL_ID}`,
        controller.signal,
        async (url, body) => {
          calls.push({ url, body });
          if (calls.length === 1) {
            assert.equal(url, PLAYLIST_URL);
            assert.equal(body, undefined);
            const firstSlice = allLessons
              .slice(0, pageSize)
              .map((spec) => makeVideoRenderer(spec));
            if (size > pageSize) {
              firstSlice.push(makeContinuationItem("page_token_1", true));
            }
            return wrapInitialHtml(
              buildPlaylistInitialData({
                title: `Course ${size}`,
                totalCountText: `${size} videos`,
                items: firstSlice,
              }),
            );
          }

          assert.equal(url, BROWSE_URL);
          assert.equal(url.includes("key="), false);
          assert.ok(typeof body === "string");
          const parsedBody = JSON.parse(body) as {
            context: { client: { clientName: string; clientVersion: string } };
            continuation: string;
          };
          assert.deepEqual(parsedBody.context, {
            client: { clientName: "WEB", clientVersion: WEB_VERSION },
          });

          const pageIndex = calls.length - 1;
          assert.equal(parsedBody.continuation, `page_token_${pageIndex}`);
          const offset = pageIndex * pageSize;
          const slice = allLessons
            .slice(offset, offset + pageSize)
            .map((spec) => makeVideoRenderer(spec));
          if (offset + pageSize < size) {
            slice.push(makeContinuationItem(`page_token_${pageIndex + 1}`));
          }
          return buildBrowseContinuationResponse(slice);
        },
      );

      assert.equal(calls.length, Math.ceil(size / pageSize));
      assert.equal(course.id, PL_ID);
      assert.equal(course.title, `Course ${size}`);
      assert.equal(course.entries.length, size);
      assert.deepEqual(course.entries[0], {
        id: videoId(0),
        title: "Lecture 1 ; {intro}",
      });
      assert.deepEqual(course.entries[1], {
        id: null,
        title: "[Private video]",
      });
      assert.deepEqual(course.entries[4], {
        id: null,
        title: "Deleted lecture",
      });
      if (size === 101) {
        assert.equal(course.entries[0].id, course.entries[50].id);
        assert.equal(course.entries[0].id, course.entries[100].id);
      }
    });
  }

  it("reads only the actual selected playlist list and ignores unselected tabs, recommendation shelves, and section-level continuations", async () => {
    const html = wrapInitialHtml(
      buildPlaylistInitialData({
        title: "Selected Course",
        totalCountText: "2 videos",
        items: [
          makeVideoRenderer({ id: videoId(1), title: "Lesson A", displayIndex: "1" }),
          makeVideoRenderer({ id: videoId(2), title: "Lesson B", displayIndex: "2" }),
        ],
        extraTabs: [
          {
            tabRenderer: {
              selected: false,
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            playlistVideoListRenderer: {
                              playlistId: PL_OTHER,
                              contents: [
                                makeVideoRenderer({
                                  id: videoId(99),
                                  title: "Unselected Tab Video",
                                  playlistId: PL_OTHER,
                                }),
                              ],
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
        extraSections: [
          {
            itemSectionRenderer: {
              contents: [
                {
                  shelfRenderer: {
                    title: { simpleText: "Recommended" },
                    content: {
                      verticalListRenderer: {
                        items: [
                          makeVideoRenderer({
                            id: videoId(88),
                            title: "Recommended Distraction",
                            playlistId: PL_OTHER,
                          }),
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
          makeContinuationItem("recommendations_continuation_should_be_ignored"),
        ],
      }),
    );

    let callCount = 0;
    const course = await fetchPublicPlaylist(
      PLAYLIST_URL,
      new AbortController().signal,
      async () => {
        callCount += 1;
        return html;
      },
    );

    assert.equal(callCount, 1);
    assert.deepEqual(course.entries, [
      { id: videoId(1), title: "Lesson A" },
      { id: videoId(2), title: "Lesson B" },
    ]);
  });

  it("reads modern lesson rows across pages and verifies the sidebar count", async () => {
    const lockupInitial = {
      sidebar: {
        playlistSidebarRenderer: {
          items: [
            {
              playlistSidebarPrimaryInfoRenderer: {
                stats: [{ runs: [{ text: "2" }, { text: " videos" }] }],
              },
            },
          ],
        },
      },
      microformat: {
        microformatDataRenderer: {
          urlCanonical: PLAYLIST_URL.replace("https:", "http:"),
          title: "Modern Lockup Course",
        },
      },
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                selected: true,
                endpoint: { browseEndpoint: { browseId: `VL${PL_ID}` } },
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        itemSectionRenderer: {
                          contents: [
                            makeLockupVideo({
                              id: videoId(10),
                              title: "Lockup Lesson 1",
                              playlistId: PL_ID,
                              index: 0,
                            }),
                            {
                              continuationItemViewModel: {
                                continuationCommand: {
                                  innertubeCommand: {
                                    continuationCommand: { token: "lockup_page_2" },
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    };

    const lockupCourse = await fetchPublicPlaylist(
      PLAYLIST_URL,
      new AbortController().signal,
      async (_url, body) => {
        if (!body) return wrapInitialHtml(lockupInitial);
        return buildBrowseContinuationResponse([
          makeLockupVideo({
            id: videoId(11),
            title: "Lockup Lesson 2",
            playlistId: PL_ID,
            index: 1,
          }),
        ]);
      },
    );
    assert.deepEqual(lockupCourse, {
      id: PL_ID,
      title: "Modern Lockup Course",
      entries: [
        { id: videoId(10), title: "Lockup Lesson 1" },
        { id: videoId(11), title: "Lockup Lesson 2" },
      ],
    });
  });

  it("refuses to call a partial list complete without a verifiable count", async () => {
    const page = buildPlaylistInitialData({
      items: [makeVideoRenderer({ id: videoId(0), title: "Lesson" })],
    });
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => wrapInitialHtml(page),
      ),
      /full lesson count/,
    );
  });

  it("never calls request on invalid playlist inputs or pre-aborted signals", async () => {
    let calls = 0;
    const badInputs = [
      "",
      CH_ID,
      "@3Blue1Brown",
      `https://www.youtube.com/playlist?list=WL`,
      `https://www.youtube.com/playlist?list=LL`,
      `https://www.youtube.com/playlist?list=${PL_ID}&list=${PL_OTHER}`,
      `http://www.youtube.com/playlist?list=${PL_ID}`,
      `https://evil.example.com/playlist?list=${PL_ID}`,
    ];

    for (const bad of badInputs) {
      await assert.rejects(
        fetchPublicPlaylist(bad, new AbortController().signal, async () => {
          calls += 1;
          return "";
        }),
      );
    }

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, preAborted.signal, async () => {
        calls += 1;
        return "";
      }),
      /Import cancelled\./,
    );

    assert.equal(calls, 0);
  });

  it("rejects malformed ytInitialData, hidden unavailable alerts, count truncation, root ID mismatch, loops, aborts, and >5000 slots with precise errors", async () => {
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => "<html></html>"),
      /ytInitialData/,
    );
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => '<script>var ytInitialData = {"unclosed": true;</script>',
      ),
      /Truncated ytInitialData/,
    );
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => "<script>var ytInitialData = {} + alert(1);</script>",
      ),
      /trailing expression/,
    );
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => "<script>var ytInitialData = {}; var ytInitialData = {};</script>",
      ),
      /duplicate ytInitialData/,
    );

    const hiddenAlertHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "2 videos",
        alerts: [
          {
            alertWithButtonRenderer: {
              type: "INFO",
              text: { simpleText: "1 unavailable video is hidden" },
            },
          },
        ],
        items: [makeVideoRenderer({ id: videoId(1), title: "Only Visible" })],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => hiddenAlertHtml),
      /hidden unavailable videos/i,
    );

    const truncatedHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "3 videos",
        items: [
          makeVideoRenderer({ id: videoId(1), title: "One" }),
          makeVideoRenderer({ id: videoId(2), title: "Two" }),
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => truncatedHtml),
      /does not match declared total/i,
    );

    const wrongPlaylistHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        playlistId: PL_OTHER,
        totalCountText: "1 video",
        items: [makeVideoRenderer({ id: videoId(1), title: "Wrong", playlistId: PL_OTHER })],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => wrongPlaylistHtml),
      /Expected exactly one|does not match the requested playlist/i,
    );

    let loopCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        loopCalls += 1;
        if (!body) {
          return wrapInitialHtml(
            buildPlaylistInitialData({
              totalCountText: "3 videos",
              items: [
                makeVideoRenderer({ id: videoId(1), title: "First", displayIndex: "1" }),
                makeContinuationItem("loop_tok"),
              ],
            }),
          );
        }
        return buildBrowseContinuationResponse([
          makeVideoRenderer({ id: videoId(2), title: "Second", displayIndex: "2" }),
          makeContinuationItem("loop_tok"),
        ]);
      }),
      /continuation loop/i,
    );
    assert.equal(loopCalls, 2);

    const midAbort = new AbortController();
    let abortCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, midAbort.signal, async (_url, body) => {
        abortCalls += 1;
        if (!body) {
          return wrapInitialHtml(
            buildPlaylistInitialData({
              totalCountText: "3 videos",
              items: [
                makeVideoRenderer({ id: videoId(1), title: "First", displayIndex: "1" }),
                makeContinuationItem("next_tok"),
              ],
            }),
          );
        }
        midAbort.abort();
        return buildBrowseContinuationResponse([
          makeVideoRenderer({ id: videoId(2), title: "Second", displayIndex: "2" }),
          makeContinuationItem("never_fetched_tok"),
        ]);
      }),
      /Import cancelled\./,
    );
    assert.equal(abortCalls, 2);

    let overLimitDeclaredCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => {
        overLimitDeclaredCalls += 1;
        return wrapInitialHtml(
          buildPlaylistInitialData({
            totalCountText: "5,001 videos",
            items: [
              makeVideoRenderer({ id: videoId(1), title: "First" }),
              makeContinuationItem("tok_5001"),
            ],
          }),
        );
      }),
      /between 1 and 5000|5,000/i,
    );
    assert.equal(overLimitDeclaredCalls, 1);
  });

  it("rejects foreign entry playlistId and mismatched watchEndpoint videoId independently", async () => {
    const foreignPlaylistHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "1 video",
        items: [
          makeVideoRenderer({
            id: videoId(1),
            title: "Foreign Item",
            playlistId: PL_OTHER,
            displayIndex: "1",
          }),
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => foreignPlaylistHtml,
      ),
      /foreign playlist/i,
    );

    const mismatchedWatchVideoHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "1 video",
        items: [
          makeVideoRenderer({
            id: videoId(1),
            watchVideoId: videoId(2),
            title: "Mismatched Watch Video",
            displayIndex: "1",
          }),
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => mismatchedWatchVideoHtml,
      ),
      /Mismatched videoId/i,
    );
  });

  it("rejects continuation targetId mismatch independently with valid counts", async () => {
    const page1 = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "2 videos",
        items: [
          makeVideoRenderer({ id: videoId(1), title: "First", displayIndex: "1" }),
          makeContinuationItem("tok_target"),
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return page1;
        return buildBrowseContinuationResponse(
          [makeVideoRenderer({ id: videoId(2), title: "Second", displayIndex: "2" })],
          PL_OTHER,
        );
      }),
      /targetId does not match/i,
    );
  });

  it("Blocker 1: preserves video IDs when playable status or verified watch evidence outranks unavailable titles through parse, save, and reload", async () => {
    const html = wrapInitialHtml(
      buildPlaylistInitialData({
        title: "Title Edge Cases",
        totalCountText: "4 videos",
        items: [
          makeVideoRenderer({
            id: videoId(1),
            title: "Deleted video",
            playable: true,
            displayIndex: "1",
            watchIndex: 0,
          }),
          makeVideoRenderer({
            id: videoId(2),
            title: "[Private video]",
            displayIndex: "2",
            watchIndex: 1,
          }),
          makeVideoRenderer({
            id: videoId(3),
            title: "[Private video]",
            playable: false,
          }),
          makeVideoRenderer({
            id: videoId(4),
            title: "[Deleted video]",
            omitWatchEndpoint: true,
          }),
        ],
      }),
    );

    const course = await fetchPublicPlaylist(
      PLAYLIST_URL,
      new AbortController().signal,
      async () => html,
    );
    assert.deepEqual(course.entries, [
      { id: videoId(1), title: "Deleted video" },
      { id: videoId(2), title: "[Private video]" },
      { id: null, title: "[Private video]" },
      { id: null, title: "[Deleted video]" },
    ]);

    const adapter = new MemoryStorageAdapter();
    const store = new OpenTubeStore(adapter);
    await store.load();
    await store.importCourse(course);

    const reloaded = new OpenTubeStore(adapter);
    await reloaded.load();
    assert.deepEqual(reloaded.listCourses()[0]?.entries, [
      { id: videoId(1), title: "Deleted video" },
      { id: videoId(2), title: "[Private video]" },
      { id: null, title: "[Private video]" },
      { id: null, title: "[Deleted video]" },
    ]);
    assert.ok(reloaded.getVideo(videoId(1)));
    assert.ok(reloaded.getVideo(videoId(2)));
  });

  it("Blocker 2: rejects continuation error payloads and hidden unavailable alerts", async () => {
    const page1 = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "2 videos",
        items: [
          makeVideoRenderer({ id: videoId(1), title: "First", displayIndex: "1" }),
          makeContinuationItem("tok_alert"),
        ],
      }),
    );

    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return page1;
        return buildBrowseContinuationResponse(
          [makeVideoRenderer({ id: videoId(2), title: "Second", displayIndex: "2" })],
          PL_ID,
          {
            alerts: [
              {
                alertWithButtonRenderer: {
                  type: "INFO",
                  text: { simpleText: "1 unavailable video is hidden" },
                },
              },
            ],
          },
        );
      }),
      /hidden unavailable videos/i,
    );

    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return page1;
        return buildBrowseContinuationResponse(
          [makeVideoRenderer({ id: videoId(2), title: "Second", displayIndex: "2" })],
          PL_ID,
          {
            alerts: [
              {
                alertRenderer: {
                  type: "ERROR",
                  text: { simpleText: "Could not load more videos" },
                },
              },
            ],
          },
        );
      }),
      /error/i,
    );
  });

  it("Blocker 3: rejects missing video IDs on playable, unmarked, or index-only malformed rows", async () => {
    const malformedRows: Record<string, unknown>[] = [
      { playlistVideoRenderer: { index: { simpleText: "1" } } },
      { playlistVideoRenderer: { title: { simpleText: "Unmarked Missing ID" } } },
      {
        playlistVideoRenderer: {
          title: { simpleText: "[Private video]" },
          isPlayable: true,
        },
      },
    ];

    for (const row of malformedRows) {
      const html = wrapInitialHtml(
        buildPlaylistInitialData({
          totalCountText: "1 video",
          items: [row],
        }),
      );
      await assert.rejects(
        fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => html),
        /missing|invalid|malformed/i,
      );
    }
  });

  it("doesn't treat a standalone video card without a playback link as a second playlist", async () => {
    const html = wrapInitialHtml(buildPlaylistInitialData({
      totalCountText: "1 video",
      items: [makeVideoRenderer({ id: videoId(1), title: "Actual lesson" })],
      extraSections: [{
        itemSectionRenderer: {
          contents: [{
            lockupViewModel: { contentType: "LOCKUP_CONTENT_TYPE_VIDEO", contentId: videoId(2) },
          }],
        },
      }],
    }));
    const result = await fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => html);
    assert.deepEqual(result.entries, [{ id: videoId(1), title: "Actual lesson" }]);
  });

  it("Blocker 4: ignores unrelated recommendation lockup sections, retains exact playlist identity, and rejects ambiguity", async () => {
    // 4a. Main playlistVideoListRenderer + secondary recommendation lockupViewModel section -> succeeds
    const withRecLockups = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "1 video",
        items: [makeVideoRenderer({ id: videoId(1), title: "Actual Lesson", displayIndex: "1" })],
        extraSections: [
          {
            itemSectionRenderer: {
              contents: [
                makeLockupVideo({ id: videoId(90), title: "Recommended Standalone Video" }),
                makeLockupVideo({
                  id: videoId(91),
                  title: "Recommended Other Playlist",
                  playlistId: PL_OTHER,
                  index: 0,
                }),
              ],
            },
          },
        ],
      }),
    );
    const course = await fetchPublicPlaylist(
      PLAYLIST_URL,
      new AbortController().signal,
      async () => withRecLockups,
    );
    assert.deepEqual(course.entries, [{ id: videoId(1), title: "Actual Lesson" }]);

    // 4b. Page with ONLY recommendation lockups (no lockups matching PL_ID) -> fails closed
    const recOnlyInitial = {
      header: {
        playlistHeaderRenderer: {
          playlistId: PL_ID,
          title: { simpleText: "Course" },
          numVideosText: { simpleText: "1 video" },
        },
      },
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                selected: true,
                endpoint: { browseEndpoint: { browseId: `VL${PL_ID}` } },
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        itemSectionRenderer: {
                          contents: [
                            makeLockupVideo({ id: videoId(90), title: "Recommendation Only" }),
                          ],
                        },
                      },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    };
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => wrapInitialHtml(recOnlyInitial),
      ),
      /playlist video list/i,
    );

    // 4c. Ambiguous duplicate sections both matching PL_ID -> fails closed
    const duplicateMatchingSections = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "1 video",
        items: [makeVideoRenderer({ id: videoId(1), title: "Lesson 1", displayIndex: "1" })],
        extraSections: [
          {
            itemSectionRenderer: {
              contents: [
                makeLockupVideo({
                  id: videoId(1),
                  title: "Duplicate Lockup Section",
                  playlistId: PL_ID,
                  index: 0,
                }),
              ],
            },
          },
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => duplicateMatchingSections,
      ),
      /exactly one|ambiguous/i,
    );
  });

  it("Blocker 5: requires exact absolute display and watch indexes even after missing indexes on unavailable rows and across pages", async () => {
    // Slot 0 has index 1 / watch 0; Slot 1 is unavailable with no index; Slot 2 on page 2 wrongly reports displayIndex "2" (should be "3"!)
    const page1WithGap = wrapInitialHtml(
      buildPlaylistInitialData({
        totalCountText: "3 videos",
        items: [
          makeVideoRenderer({
            id: videoId(1),
            title: "First",
            displayIndex: "1",
            watchIndex: 0,
          }),
          makeVideoRenderer({
            id: null,
            title: "[Private video]",
            playable: false,
          }),
          makeContinuationItem("tok_abs_idx"),
        ],
      }),
    );

    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return page1WithGap;
        return buildBrowseContinuationResponse([
          makeVideoRenderer({
            id: videoId(3),
            title: "Shifted Display Index",
            displayIndex: "2",
            watchIndex: 2,
          }),
        ]);
      }),
      /out of order|index/i,
    );

    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return page1WithGap;
        return buildBrowseContinuationResponse([
          makeVideoRenderer({
            id: videoId(3),
            title: "Shifted Watch Index",
            displayIndex: "3",
            watchIndex: 1,
          }),
        ]);
      }),
      /out of order|index/i,
    );
  });

  it("supports >100 pages with bounded forward progress, fails early on missing count, supports localized counts, ignores commented ytInitialData, and requires live WEB clientVersion for continuations", async () => {
    // 1. Bounded progress across 115 continuation pages (116 lessons, 1 per page) succeeds
    const totalPages = 116;
    let pagedCalls = 0;
    const manyPagesCourse = await fetchPublicPlaylist(
      PLAYLIST_URL,
      new AbortController().signal,
      async (_url, body) => {
        const idx = pagedCalls++;
        const item = makeVideoRenderer({
          id: videoId(idx % 40),
          title: `Lesson ${idx + 1}`,
          displayIndex: String(idx + 1),
          watchIndex: idx,
        });
        const items =
          idx + 1 < totalPages
            ? [item, makeContinuationItem(`bounded_tok_${idx + 1}`)]
            : [item];
        if (!body) {
          return wrapInitialHtml(
            buildPlaylistInitialData({
              title: "116-Page Seminar",
              totalCountText: "116 Videos",
              items,
            }),
          );
        }
        return buildBrowseContinuationResponse(items);
      },
    );
    assert.equal(pagedCalls, 116);
    assert.equal(manyPagesCourse.entries.length, 116);

    // 2. Fails early on page 1 when count is missing without fetching continuation page 2
    let missingCountCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => {
        missingCountCalls += 1;
        return wrapInitialHtml(
          buildPlaylistInitialData({
            items: [
              makeVideoRenderer({ id: videoId(1), title: "First" }),
              makeContinuationItem("should_never_be_requested"),
            ],
          }),
        );
      }),
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "missing_count",
    );
    assert.equal(missingCountCalls, 1);

    // 3. Supports localized video counts while ignoring view counts and dates
    for (const countLabel of [
      "2 Videos",
      "2\u00A0vidéos",
      "2 vídeos",
      "2 本の動画",
      "2개의 동영상",
      "2 个视频",
      "Видео: 2",
    ]) {
      const localizedData = {
        sidebar: {
          playlistSidebarRenderer: {
            items: [
              {
                playlistSidebarPrimaryInfoRenderer: {
                  stats: [
                    { simpleText: "54.321 Aufrufe" },
                    { simpleText: "Aktualisiert am 23.12.2026" },
                    { simpleText: countLabel },
                  ],
                },
              },
            ],
          },
        },
        microformat: {
          microformatDataRenderer: { urlCanonical: PLAYLIST_URL, title: "Localized" },
        },
        contents: buildPlaylistInitialData({
          items: [
            makeVideoRenderer({ id: videoId(1), title: "L1", displayIndex: "1" }),
            makeVideoRenderer({ id: videoId(2), title: "L2", displayIndex: "2" }),
          ],
        }).contents,
      };
      const localizedCourse = await fetchPublicPlaylist(
        PLAYLIST_URL,
        new AbortController().signal,
        async () => wrapInitialHtml(localizedData),
      );
      assert.equal(localizedCourse.entries.length, 2);
    }

    // Localized zero-videos string fails closed early
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () =>
        wrapInitialHtml(
          buildPlaylistInitialData({
            totalCountText: "Keine Videos",
            items: [makeVideoRenderer({ id: videoId(1), title: "Ghost" })],
          }),
        ),
      ),
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "invalid_count",
    );

    // 4. Ignores commented-out and string-literal ytInitialData before and after the real script
    const realData = buildPlaylistInitialData({
      title: "Uncommented Real Playlist",
      totalCountText: "1 video",
      items: [makeVideoRenderer({ id: videoId(7), title: "Real Lesson", displayIndex: "1" })],
    });
    const commentedHtml = [
      "<!doctype html><html><body>",
      '<!-- <script>var ytInitialData = {"fakeHtmlComment": true};</script> -->',
      '<script src="https://www.youtube.com/s/desktop/app.js">var ytInitialData = {"external": true};</script>',
      "<script>",
      '// var ytInitialData = {"lineComment": true};',
      '/* var ytInitialData = {"blockComment": true}; */',
      'const label = "var ytInitialData = {\\"stringLiteral\\": true};";',
      `var ytInitialData = ${JSON.stringify(realData)};`,
      '// window["ytInitialData"] = {"trailingComment": true};',
      "</script>",
      "<!-- var ytInitialData = {}; -->",
      "</body></html>",
    ].join("\n");

    // Notice: single-page playlist also succeeds without ytcfg clientVersion
    const uncommentedCourse = await fetchPublicPlaylist(
      PLAYLIST_URL,
      new AbortController().signal,
      async () => commentedHtml,
    );
    assert.equal(uncommentedCourse.title, "Uncommented Real Playlist");
    assert.deepEqual(uncommentedCourse.entries, [{ id: videoId(7), title: "Real Lesson" }]);

    // 5. Multi-page playlist without any WEB clientVersion fails closed instead of using a stale hardcoded version
    const noVersionMultiPageHtml = `<script>var ytInitialData = ${JSON.stringify(
      buildPlaylistInitialData({
        totalCountText: "2 videos",
        items: [
          makeVideoRenderer({ id: videoId(1), title: "First", displayIndex: "1" }),
          makeContinuationItem("needs_version_tok"),
        ],
      }),
    )};</script>`;
    let noVersionCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => {
        noVersionCalls += 1;
        return noVersionMultiPageHtml;
      }),
      (err: unknown) =>
        err instanceof PlaylistImportError && err.code === "missing_client_version",
    );
    assert.equal(noVersionCalls, 1);
  });
});
