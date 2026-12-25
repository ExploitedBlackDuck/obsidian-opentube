import { it } from "node:test";
import assert from "node:assert/strict";
import { fetchCourseSource } from "../src/network/courseSource";
import { parseCourse, courseProgress } from "../src/services/courses";
import { MemoryStorageAdapter, OpenTubeStore } from "../src/storage/store";
import { exportLibraryJson, importLibraryJson, reviewBackup } from "../src/storage/importExport";

const playlistId = "PL" + "r".repeat(32);
const url = "https://www.youtube.com/playlist?list=" + playlistId;
const ids = ["Lesson00001", "Lesson00002", "Lesson00003", "Lesson00004"];
const titles = ["Deleted video", "Private video", "Unavailable video", "Restricted"];

it("keeps playable IDs through API preview, reload and backup while retaining private slots", async () => {
  const items = titles.map((title, position) => ({
    snippet: { playlistId, position, title, resourceId: { videoId: ids[position] } },
    status: { privacyStatus: ["public", "unlisted", "public", "private"][position] },
  }));
  const response = await fetchCourseSource(url, "fixture", new AbortController().signal,
    async () => Response.json({ pageInfo: { totalResults: items.length }, items }));
  const course = parseCourse(JSON.stringify(response));
  const disk = new MemoryStorageAdapter();
  const original = new OpenTubeStore(disk);
  await original.load();
  await original.importCourse(course);
  const expected = [...ids.slice(0, 3), null];
  assert.deepEqual(course.entries.map(e => e.id), expected);
  await original.setVideoStatus(ids[0], "watched");
  await original.linkVideoNote(ids[0], "Notes/Lecture.md");

  const reopened = new OpenTubeStore(disk);
  await reopened.load();
  assert.deepEqual(reopened.listCourses()[0].entries.map(e => e.id), expected);
  const restored = new OpenTubeStore(new MemoryStorageAdapter());
  await restored.load();
  await importLibraryJson(restored, exportLibraryJson(reopened.getData()));
  const saved = restored.listCourses()[0];
  assert.deepEqual(saved.entries.map(e => e.id), expected);
  assert.equal(restored.getVideo(ids[0])?.notePath, "Notes/Lecture.md");
  assert.deepEqual(courseProgress(saved, id => restored.getVideo(id)?.watchStatus === "watched"),
    { done: 1, total: 3, next: ids[1] });
});

it("merges only missing links and preserves local ordering, progress and notes across reload", async () => {
  const disk = new MemoryStorageAdapter();
  const local = new OpenTubeStore(disk);
  const backup = new OpenTubeStore(new MemoryStorageAdapter());
  const entries = ids.map((id, i) => ({ id, title: "Lecture " + i }));
  await local.load();
  await backup.load();
  await local.importCourse({ id: playlistId, title: "My seminar", entries });
  await backup.importCourse({ id: playlistId, title: "Earlier title", entries: [...entries].reverse() });
  await local.linkVideoNote(ids[1], "Local.md");
  await local.setVideoStatus(ids[0], "watched");
  await backup.linkVideoNote(ids[0], "Missing.md");
  await backup.linkVideoNote(ids[1], "Old.md");
  const raw = exportLibraryJson(backup.getData());
  const preview = reviewBackup(local, raw);
  await importLibraryJson(local, raw, { validatePreview: preview.validate });
  const reopened = new OpenTubeStore(disk);
  await reopened.load();
  assert.equal(reopened.getVideo(ids[0])?.notePath, "Missing.md");
  assert.equal(reopened.getVideo(ids[1])?.notePath, "Local.md");
  assert.equal(reopened.getVideo(ids[0])?.watchStatus, "watched");
  assert.deepEqual(reopened.listCourses(), [{ id: playlistId, title: "My seminar", entries }]);
});

it("rejects missing API lesson IDs unless there's evidence of an unavailable lesson", async () => {
  const read = (privacyStatus?: string, title = "Lecture") => fetchCourseSource(
    url, "fixture", new AbortController().signal, async () => Response.json({
      pageInfo: { totalResults: 1 },
      items: [{ snippet: { playlistId, position: 0, title }, status: { privacyStatus } }],
    }),
  );
  for (const status of [undefined, "public", "unlisted", "privacyStatusUnspecified"]) {
    await assert.rejects(read(status), /incomplete|changed|order/i);
  }
  assert.equal((await read("private")).entries[0].id, null);
  assert.equal((await read(undefined, "Deleted video")).entries[0].id, null);
});

it("keeps the local count check when a preview is copied or edited", async () => {
  const store = new OpenTubeStore(new MemoryStorageAdapter());
  await store.load();
  const entries = ids.map(id => ({ id, title: id }));
  await store.importCourse({ id: playlistId, title: "Course", entries });
  const partial = parseCourse(JSON.stringify({ id: playlistId, entries: entries.slice(0, 1) }));
  await assert.rejects(store.importCourse({ ...partial, title: "Edited" }), /playlist_count/);
  const complete = parseCourse(JSON.stringify({ id: playlistId, playlist_count: entries.length, entries }));
  await assert.rejects(store.importCourse({ ...complete, entries: entries.slice(1) }), /playlist_count/);
  assert.deepEqual(store.listCourses()[0].entries, entries);
});
