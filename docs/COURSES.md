# Import a course in OpenTube for Obsidian

This guide covers the 2.5.0-beta.2 desktop preview. OpenTube 2.4.1 doesn't include the importer. Use a disposable vault while testing.

## Import directly from YouTube

1. Open **OpenTube → Courses**. If you've saved a course, expand **Import full playlist**.
2. Paste a public playlist URL such as `https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D` and choose **Preview URL**.
3. Compare the lesson count and order with YouTube. Choose **Save course** or **Cancel preview**.

You don't need a Google API key, an account or an external helper. The preview contacts YouTube for public metadata and follows additional pages. It doesn't download videos. It stops if it can't verify the full count or if the playlist exceeds 5,000 entries. YouTube can change its page layout or restrict access. If preview fails, your saved course stays intact.

### What OpenTube can read

OpenTube reads the selected playlist on a public YouTube desktop page. It supports the classic list of video rows and the newer layout with video cards. It follows continuation pages for the selected playlist and checks the lesson count and order before offering to save. Recommendations aren't lessons. OpenTube recognizes several localized video counts, including German, French and Spanish. It stops if YouTube omits a count or the information needed to fetch the next page.

A deleted or private lesson can remain in its original position if YouTube returns an unavailable placeholder. If YouTube hides entries or changes the playlist during import, the preview may stop. Check the playlist in a signed-out browser, then retry. If the count still can't be verified, use a local export.

### If a preview stalls

Each public page has a 15-second timeout. The full request sequence has a 60-second limit. Cancelling closes the preview. Obsidian may still be finishing a network request in the background. If you see a busy message, wait 30 seconds before retrying.

### Updating or removing a course

Preview the same playlist again to update the lesson order. OpenTube fills in your saved course title. You can edit it before saving. Watched progress follows each video across courses. If a lesson’s title changes, OpenTube updates its library title when the course supplied the original title. Videos managed by a channel feed keep their feed metadata.

Choose **Remove** and then **Confirm remove** to drop a course from the list. Choose **Keep course** to cancel. Your videos, watch progress and Markdown notes stay in place. If the save fails, check available disk space and folder permissions, then confirm removal again.

### Backups and notes

By default, merging a backup adds missing courses, fills in missing note links and keeps your current lesson order. To recover a previous lesson list, enable **Restore existing course lesson order on JSON import** before reviewing the backup. Check the number of affected courses before merging. The backup can add or remove lessons from those courses. Your custom course titles and existing note links stay in place.

Leave the separate viewing status option off to keep your progress. If the library changes during review, preview the backup again.

A library backup records links to Markdown notes. It doesn't contain the note text. Back up your vault as well. When moving to another vault, copy the notes with their original relative paths before importing the library backup.

## Optional local JSON fallback

If you have Node.js and yt-dlp installed, open a terminal in the plugin source directory and run the following command. Replace the example link with your public YouTube playlist link.

```sh
node scripts/prepare-course.mjs "https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D"
```

The helper contacts YouTube for playlist metadata. It doesn't download video files or ask for a login. It runs outside Obsidian and ignores personal yt-dlp configurations. It writes a JSON file named after the playlist ID in the current directory. For the example, look for `PL49CF3715CB9EF31D.json`.

If the file already exists, rename it before running the command again. If YouTube doesn't provide a consistent count or the playlist exceeds 5,000 entries, the helper stops. Check the preview against the original playlist because YouTube may hide unavailable lessons.

To replace an existing course, use an export with a whole-number `playlist_count` that matches the number of entries. If the file includes `playlist_index` values, they must match the lesson positions starting at 1. If the check fails, export the full playlist again or preview its URL.

Keep the original export until you've reopened the course and checked the order. You still need an internet connection to stream the lectures.

## Save and study

1. Open the OpenTube dashboard and choose **Courses**. If you already have a course, expand **Import full playlist**.
2. For a local export, expand **Import a local JSON file instead** and choose the JSON file. For a URL, follow the steps above. You can also paste its contents and select **Preview JSON**. OpenTube reads the file locally.
3. Check the name, order, repeats and unavailable lessons. Edit the title if needed. Choose **Save course** or **Cancel preview**.
4. Select a lesson to play it. Check its box when you've watched it. **Resume** opens the first unwatched lesson. It doesn't seek to a saved playback time.
5. To update a course, import the same playlist ID and choose **Reimport course**. The new order replaces the previous order. Existing videos keep their notes and watched status. Lessons removed from the course remain in the library.

Repeated lessons share one watched status and note, even across courses. Unavailable entries retain their position and don't count toward completion. A course import is a snapshot. Use **+ Channel or playlist** separately to follow new uploads.

## Optional Google API key

Paste a standard public YouTube playlist URL and enter a YouTube Data API key. Choose **Preview URL**. OpenTube requests the playlist from Google, clears the key field and doesn't store the key in the library. Review the title and lessons before saving. This route was tested with simulated API responses. It still needs a live check.
