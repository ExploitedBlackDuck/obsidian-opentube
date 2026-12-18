# Using OpenTube in Obsidian

[Install and add your first channel](../README.md) · [Playback](#choose-a-player) · [Notes](#take-notes) · [Backups](#back-up-your-library) · [Privacy](#privacy-and-network-access)

## Show YouTube thumbnails

Open **Settings → OpenTube** and turn on **Load remote thumbnails**. Return to the dashboard and select a channel to see its videos. Press **V** if you’d like to switch from the list to the grid.

![Dave’s Garage in OpenTube with thumbnails for the Lincoln Mark III, PDP-11 packet loss and GPU driving simulation videos](screenshots/garage.jpg)

OpenTube starts with thumbnails off because loading them contacts YouTube’s image servers. If you see a channel name in place of an image, check the setting and your connection. The examples below show how the dashboard looks with thumbnails off.

*These screenshots show OpenTube 2.0.0 on macOS. The thumbnail examples use public videos with sample viewing statuses. The other examples use fictional subscriptions and a simulated feed failure.*

## Organize your queue

Open **Unwatched Queue** to decide what to watch. The panel button beside the heading shows or hides your library. Use **New collection** to group channels by topic. Select a channel to see its videos.

![Grid with channels in nested collections and local thumbnail placeholders](screenshots/dashboard.jpg)

Press **V** to switch between the grid and compact list. **Continue watching** lists videos you marked **Watching**. You control the status yourself. OpenTube doesn't record playback position.

![Compact rows with viewing status and action buttons](screenshots/list.jpg)

## Change a subscription

Select a channel, then **Edit channel**. Paste the new address and choose **Save & Refresh**. If it points to a different channel, OpenTube adds it separately so you keep your history. Use **Refresh Channel** to check just this subscription.

![A selected channel with Edit channel and Refresh Channel](screenshots/subscription.jpg)

Choose a refresh interval and **Save only**. Enable automatic checks in OpenTube settings. Startup checks and notifications are separate options. Paused channels skip scheduled checks.

![Channel settings for URL, collection, favorites, refresh interval and pause](screenshots/edit.jpg)

## Find older videos

A plain channel URL uses the usual uploads feed. A URL ending in `/videos` or **Exclude YouTube Shorts** selects an experimental long-form playlist. It can be unavailable. The results may differ from YouTube's Videos tab. Switching feeds keeps existing entries.

- **Check both public feeds** normally checks the long-form feed after a successful regular check. OpenTube removes duplicates. Extra history starts as Unwatched without new-upload alerts.
- Under **Edit channel → More history**, choose **Check feed** to try the other feed once. Frequent uploads can fall between checks.
- For older entries, paste CSV rows under the supplied header. Use `video_id,title,published,format,duration` with dates like `2026-11-24`. Format and duration are optional. Reimporting preserves status.
- The optional Google API import can fetch additional uploads including Shorts. You can skip it.

If a check fails, open **Channel health**. Verify the channel address and connection, then choose **Retry**. Saved videos remain available. Use **Retry failed** for all eligible failures.

![A simulated timeout with Retry beside the affected channel](screenshots/health.jpg)

## Search and update several videos

Press **/** to search. Filter by format, date or status. Format labels are estimates. **Live** can include recordings. Correct a label in **Video details**. Choose **Save search**, enter a name and reopen it from the library to see current results.

![Naming a saved search](screenshots/search.jpg)

Choose **Select** and check the rows you want. **Loaded** selects the current page. **All matches** can include unloaded results. Check the count before choosing an action and pressing **Apply**. Choose **Done** to leave selection mode.

![Selection mode with one video checked](screenshots/bulk.jpg)

## Choose a player

Choose **Play with…** for one video or set **Default playback** to **Ask every time**. **Copy link** copies the public URL without opening a player.

![Default browser, DuckDuckGo for Mac, In Obsidian and Copy link](screenshots/playback.jpg)

Use your signed-in browser for Premium. On macOS, **DuckDuckGo for Mac** sends the video URL to the installed DuckDuckGo app. Configure Duck Player there. Its settings don't apply to the embedded player. If the app can't open, choose a different player manually.

## Take notes

Open **Video details** with the information button. Enter the timestamp under **Video notes**, separate from the duration field. Write your thought and choose **Create Note** or **Append / Open Note**. For example, `1:23` creates a link starting at 83 seconds.

![A timestamp and comment in the Video notes fields](screenshots/timestamp.jpg)

With Obsidian Bases available, choose **Open Obsidian Base** on the dashboard to view video notes in a table. The table shows notes you've created. Existing Base files stay intact.

![A video note listed by publication date, title and channel in Bases](screenshots/bases.jpg)

For bookmarks, enable OpenMarks saving in **Settings → OpenTube** and press **B** on a video. **OpenMarks plugin only** requires the [Obsidian plugin](https://github.com/ExploitedBlackDuck/OpenMarks). **Auto** can save a standalone Markdown bookmark if the integration isn't available. OpenMarks doesn't automatically index that fallback folder.

## Back up your library

Choose **Import / Export → Download JSON**. Store it privately and back up your Markdown files separately. To move subscriptions alone, use OPML. You can also import a subscriptions CSV with the columns `Channel Id,Channel Url,Channel Title`. Preview before confirming. Refresh to fetch videos afterward.

![Import and export with JSON and OPML downloads, file selection and preview](screenshots/import.jpg)

To restore JSON, select the file, choose **Preview import**, review conflicts and choose **Merge backup**. Local settings and matching statuses stay in place by default. To replace statuses, enable overwrite and preview again. If saving fails, keep the vault open, try **Retry save** and export a backup.

Before bulk edits, removals, cleanup and library merges, OpenTube verifies a recovery copy. It rotates three files in the plugin folder. Use **Import / Export → Local recovery copies** to preview a merge. Recovery copies omit settings and note contents. Individual status changes and regular checks don't trigger copies.

**Watched video retention** starts at **Keep all**. A shorter period enables manual review of older archived watched entries. Cleanup requires confirmation and protects current entries, Watch Later, linked notes and bookmarks. Earlier backups may still contain removed items.

## Privacy and network access

- Channel resolution and feed checks contact `www.youtube.com`. A channel ID skips the handle lookup. Subscription imports can run locally.
- Remote thumbnails load from YouTube image hosts such as `i.ytimg.com`. Turn them off to use local placeholders.
- Embedded playback loads `youtube-nocookie.com` on demand. Google can receive requests and show ads. External playback uses your chosen browser and may affect its history.
- Optional history import sends a one-time API key in a request header to `www.googleapis.com`. OpenTube doesn't save it. Never enter a Google password.
- OpenMarks controls its own favicon requests. Sync software may copy plain-text plugin data, exports and recovery files to other devices.

Open **Privacy and activity** for session counts. They reset when the plugin reloads. Thumbnail totals can include cached images. The counters don't measure traffic inside a browser or player.

![The session activity panel showing manual refresh and remote thumbnails off](screenshots/privacy.jpg)

## Keyboard shortcuts

Press **?** on the dashboard for the complete list. Try **J** and **K** to move, **Enter** to open, **L** for Watch Later and **N** for a note.

![Keyboard reference for navigation, status, bookmarks and notes](screenshots/shortcuts.jpg)

[Back to setup](../README.md) · [Help test OpenTube](COMMUNITY_TESTING.md)
