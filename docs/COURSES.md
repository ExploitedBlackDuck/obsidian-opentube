# Import a course in OpenTube for Obsidian

This is a development preview. OpenTube 2.4.1 doesn't include the importer. Use a disposable vault while testing.

## Import directly from YouTube

1. Open **OpenTube → Courses**. If you've saved a course, expand **Import full playlist**.
2. Paste a public playlist URL such as `https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D` and choose **Preview URL**.
3. Compare the lesson count and order with YouTube. Choose **Save course** or **Cancel preview**.

You don't need a Google API key, an account or an external helper. The preview contacts YouTube for public metadata and follows additional pages. It doesn't download videos. It stops if it can't verify the full count or if the playlist exceeds 5,000 entries. YouTube can change its page layout or restrict access. If preview fails, your saved course stays intact.

## Optional local JSON fallback

If you have Node.js and yt-dlp installed, open a terminal in the plugin source directory and run the following command. Replace the example link with your public YouTube playlist link.

```sh
node scripts/prepare-course.mjs "https://www.youtube.com/playlist?list=PL49CF3715CB9EF31D"
```

The helper contacts YouTube for playlist metadata. It doesn't download video files or ask for a login. It runs outside Obsidian and ignores personal yt-dlp configurations. It writes a JSON file named after the playlist ID in the current directory. For the example, look for `PL49CF3715CB9EF31D.json`.

If the file already exists, rename it before running the command again. If YouTube doesn't provide a consistent count or the playlist exceeds 5,000 entries, the helper stops. Check the preview against the original playlist because YouTube may hide unavailable lessons.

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
