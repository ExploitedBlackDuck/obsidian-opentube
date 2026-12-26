# OpenTube for Obsidian desktop 2.6.0 acceptance checks

Use odd minor versions for development and even minor versions for stable releases. Record the OS, architecture, Obsidian version, plugin version and build hash for each run. A VM result applies to that guest and architecture. Use a disposable local vault with sync off. Repeat on a fresh install and a copy of a 2.4.1 test vault with a saved note, watched lesson and Watch Later item. Back up the entire test vault before upgrading.

| Native check | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Release candidate fresh install and upgrade | Pending | Pending | Pending |
| Course ordering, cancellation and resume | Pending | Pending | Pending |
| Filters and multiple memberships | Pending | Pending | Pending |
| Caption retrieval and manual fallback | Pending | Pending | Pending |
| Quote and reopen Markdown without OpenTube | Pending | Pending | Pending |

## Start with the public beta.2

Download the three [2.5.0-beta.2 assets](https://github.com/ExploitedBlackDuck/obsidian-opentube/releases/tag/2.5.0-beta.2). With the test vault closed, put them in its .obsidian/plugins/opentube directory. Reopen it, enable OpenTube and confirm the version.

1. Paste a public playlist with over 15 lessons into Courses. Leave the API key empty. Compare the preview with the public ordering and final lesson. Cancel once and confirm that nothing was saved.
2. Import it, mark two lessons watched and add a timestamped note. Restart and resume. Reimport and confirm one course, the same lesson order, saved progress and original note link.
3. Try an unavailable playlist and interrupt a preview. Look for a clear explanation. Verify the previous course still opens.

## Repeat on the next candidate and add these checks

- Use a channel with both tutorials and reviews. Include tutorial and exclude review. Check a mixed title, a hidden video and an individual override. Reset it, refresh and restart. Verify saved items, courses, history and notes remain available.
- Assign one channel to Tech and Tech/Python. Expect one channel in the parent total. Remove one membership and verify the other remains. Repeat a PocketTube import twice. Restore a library backup in a separate test vault and compare memberships and filters.
- With downloads disabled, start, refresh, browse and open a video. Expect no helper launch. Use an authorized captioned example in English and German. Check manual download and opt-in retrieval. Reopen offline after editing a saved transcript. Confirm the edit survives. Try missing captions, a missing executable, a path with spaces and cancellation. Verify manual import still works.
- Quote a passage starting at 1:23 into an existing note. Check the 83-second link, source, citation and draft. Repeat the quote and check for duplicates. Try untimed text. Disable OpenTube and verify the Markdown remains readable.

Stop on a crash or data loss. Record the time, last action and reproduction steps. Keep raw logs private. Inspect crash reports before resuming. A short repeat of each workflow is enough for this pass.
