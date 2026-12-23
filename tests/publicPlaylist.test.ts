import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchPublicPlaylist } from "../src/network/publicPlaylist";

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
  if (spec.id !== null && spec.playable !== false) {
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
        ...(opts.totalCountText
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
): string {
  return JSON.stringify({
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
      sidebar: { playlistSidebarRenderer: { items: [
        { playlistSidebarPrimaryInfoRenderer: { stats: [{ runs: [{text:"2"}, {text:" videos"}] }] } }
      ] } },
      microformat: {
        microformatDataRenderer: { urlCanonical: PLAYLIST_URL.replace("https:", "http:"), title: "Modern Lockup Course" },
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
                            {
                              lockupViewModel: {
                                contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
                                contentId: videoId(10),
                                metadata: {
                                  lockupMetadataViewModel: {
                                    title: { content: "Lockup Lesson 1" },
                                  },
                                },
                                rendererContext: {
                                  commandContext: {
                                    onTap: {
                                      innertubeCommand: {
                                        watchEndpoint: {
                                          videoId: videoId(10),
                                          playlistId: PL_ID,
                                          index: 0,
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            },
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
          {
            lockupViewModel: {
              contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
              contentId: videoId(11),
              metadata: {
                lockupMetadataViewModel: {
                  title: { content: "Lockup Lesson 2" },
                },
              },
              rendererContext: {
                commandContext: {
                  onTap: {
                    innertubeCommand: {
                      watchEndpoint: {
                        videoId: videoId(11),
                        playlistId: PL_ID,
                        index: 1,
                      },
                    },
                  },
                },
              },
            },
          },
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
    const page = buildPlaylistInitialData({items: [makeVideoRenderer({id:videoId(0), title:"Lesson"})]});
    await assert.rejects(fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal,
      async () => wrapInitialHtml(page)), /full lesson count/);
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
    );

    assert.equal(calls, 0);
  });

  it("fails closed on incomplete pages, hidden unavailable alerts, mismatched IDs, reordered items, continuation loops, mid-flight aborts, and >5000 slots", async () => {
    // 1. Malformed / truncated / duplicate / expression ytInitialData
    for (const badHtml of [
      "<html><body>No data here</body></html>",
      "<script>var ytInitialData = {\"unclosed\": true;</script>",
      "<script>var ytInitialData = {} + alert(1);</script>",
      `<script>var ytInitialData = {}; var ytInitialData = {};</script>`,
    ]) {
      await assert.rejects(
        fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => badHtml),
      );
    }

    // 2. Hidden unavailable videos alert fails closed as incomplete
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
    );

    // 3. Truncated count mismatch (header says 3 videos, page ends after 2)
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
    );

    // 4. Mismatched root playlist ID on returned page
    const wrongPlaylistHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        playlistId: PL_OTHER,
        items: [makeVideoRenderer({ id: videoId(1), title: "Wrong", playlistId: PL_OTHER })],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => wrongPlaylistHtml),
    );

    // 5. Foreign entry inside selected playlist list
    const foreignEntryHtml = wrapInitialHtml(
      buildPlaylistInitialData({
        items: [
          makeVideoRenderer({ id: videoId(1), title: "Foreign Item", playlistId: PL_OTHER }),
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async () => foreignEntryHtml),
    );

    // 6. Out-of-order / reordered items across pages
    const reorderedPage1 = wrapInitialHtml(
      buildPlaylistInitialData({
        items: [
          makeVideoRenderer({ id: videoId(1), title: "First", displayIndex: "1" }),
          makeContinuationItem("tok_reorder"),
        ],
      }),
    );
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return reorderedPage1;
        return buildBrowseContinuationResponse([
          makeVideoRenderer({ id: videoId(2), title: "Repeated Index 1", displayIndex: "1" }),
        ]);
      }),
    );

    // 7. Mismatched continuation targetId
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        if (!body) return reorderedPage1;
        return buildBrowseContinuationResponse(
          [makeVideoRenderer({ id: videoId(2), title: "Second", displayIndex: "2" })],
          PL_OTHER,
        );
      }),
    );

    // 8. Continuation loop detection
    let loopCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        loopCalls += 1;
        if (!body) {
          return wrapInitialHtml(
            buildPlaylistInitialData({
              items: [
                makeVideoRenderer({ id: videoId(1), title: "First" }),
                makeContinuationItem("loop_tok"),
              ],
            }),
          );
        }
        return buildBrowseContinuationResponse([
          makeVideoRenderer({ id: videoId(2), title: "Second" }),
          makeContinuationItem("loop_tok"),
        ]);
      }),
    );
    assert.equal(loopCalls, 2);

    // 9. Mid-flight abort stops pagination immediately
    const midAbort = new AbortController();
    let abortCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, midAbort.signal, async (_url, body) => {
        abortCalls += 1;
        if (!body) {
          return wrapInitialHtml(
            buildPlaylistInitialData({
              items: [
                makeVideoRenderer({ id: videoId(1), title: "First" }),
                makeContinuationItem("next_tok"),
              ],
            }),
          );
        }
        midAbort.abort();
        return buildBrowseContinuationResponse([
          makeVideoRenderer({ id: videoId(2), title: "Second" }),
          makeContinuationItem("never_fetched_tok"),
        ]);
      }),
    );
    assert.equal(abortCalls, 2);

    // 10. >5000 declared count fails closed on page 1 without fetching continuation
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
    );
    assert.equal(overLimitDeclaredCalls, 1);

    // 11. >5000 undeclared streaming entries fails closed immediately at slot 5001
    let streamingCalls = 0;
    await assert.rejects(
      fetchPublicPlaylist(PLAYLIST_URL, new AbortController().signal, async (_url, body) => {
        streamingCalls += 1;
        const batch = Array.from({ length: 2501 }, (_, i) =>
          makeVideoRenderer({
            id: videoId((i + (body ? 2501 : 0)) % 1000),
            title: `Item ${i}`,
          }),
        );
        batch.push(makeContinuationItem(`stream_${streamingCalls}`));
        if (!body) {
          return wrapInitialHtml(buildPlaylistInitialData({ items: batch }));
        }
        return buildBrowseContinuationResponse(batch);
      }),
    );
    assert.equal(streamingCalls, 2);
  });
});
