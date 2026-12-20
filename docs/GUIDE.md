# Using OpenTube in Obsidian

[Install and add your first channel](../README.md) · [Playback](#choose-a-player) · [Notes](#take-notes) · [Backups](#back-up-your-library) · [Privacy](#privacy-and-network-access) · [Updates and removal](#update-or-remove-opentube) · [FAQ](#frequently-asked-questions) · [Troubleshooting](#troubleshooting)

## Try the 2.4.0 desktop candidate

Choose **Paste video link** to take notes without following a channel. The embedded player can capture time. Use manual timestamps with external players. See [capture shortcuts and draft storage](PREVIEW.md#choose-a-capture-shortcut) and [transcript search](TRANSCRIPTS.md). Import only captions you have permission to keep.

### First-time setup in 2.4.0

The welcome screen shows three steps for taking your first note. You can skip setup and paste a video link right away. To see the walkthrough again, open **Settings → OpenTube → Guided setup → Next**. Close the window to leave your preferences unchanged.

The main settings page covers thumbnails, playback, automatic refresh, the notes folder, the capture shortcut and the dashboard layout. Choose **Advanced settings** for network limits, filters, drafts, cleanup, Bases and OpenMarks. On older versions of Obsidian, expand **Advanced settings** at the bottom of the page.

### Where to find controls in 2.4.0

- Choose **Paste video link → Play in Obsidian**. Start the video, click **Capture time**, write a thought and choose **Save note**.
- On a card, use **Note** to create or open its Markdown note. The clock toggles **Watch Later**. Choose **…** for **Video details**, viewing status or OpenMarks when enabled.
- Beside **Refresh All**, choose **…** for transcript search, channel health, import and export, Bases or clearing New badges. Failed checks add a retry option.
- **New** and **Continue watching** are in the library sidebar. Use the panel button beside the heading if the sidebar is hidden.

## Show YouTube thumbnails

In 2.4.0, switch on **YouTube thumbnails** on the welcome screen or at the bottom of the video grid or list. This saves the choice immediately. Images come from `i.ytimg.com`. The switch starts off and works independently of automatic refresh.

You can also open **Settings → OpenTube** and turn on **Load remote thumbnails**. Return to the dashboard and select a channel to see its videos. Press **V** if you’d like to switch from the list to the grid.

![Dave’s Garage in OpenTube with thumbnails for the Lincoln Mark III, PDP-11 packet loss and GPU driving simulation videos](screenshots/garage.jpg)

OpenTube starts with thumbnails off because loading them contacts YouTube’s image servers. If a card shows a channel name instead of an image, check the switch below the videos. If it’s already on, check your connection. A missing feed image falls back to the standard YouTube thumbnail. Fictional demo videos don’t have YouTube artwork. The dark grid under **Organize your queue** shows the local placeholders.

*These screenshots show OpenTube 2.0.0 on macOS. The demo vault combines public videos with sample viewing statuses and fictional subscriptions. The feed failure is simulated.*

## Organize your queue

Open **Unwatched Queue** to decide what to watch. The panel button beside the heading shows or hides your library. Use **New collection** to group channels by topic. Select a channel to see its videos.

![Grid with channels in nested collections and local thumbnail placeholders](screenshots/dashboard.jpg)

Press **V** to switch between the grid and compact list. **Continue watching** lists videos you marked **Watching**. You control the status yourself. OpenTube doesn't record playback position.

![Compact rows with viewing status and action buttons](screenshots/list.jpg)

### Save a video for later

Select a video and press **L**, or click its clock button. Open **Watch Later** in the sidebar to find it again. Use the same control to remove it from that list. The video stays in your library.

![Watch Later in light mode with six saved videos across three channels](screenshots/later.jpg)

Press **V** to compare the same queue in a compact list. Choose **All Videos** to include videos outside Watch Later.

![Compact Watch Later list with thumbnails and a clock button on each row](screenshots/compact.jpg)

<details>
<summary>See the full library in light mode</summary>

![All Videos in light mode with the note and bookmark icons highlighted on a Dave’s Garage video](screenshots/light.jpg)

</details>

## Change a subscription

Select a channel, then choose **… → Edit channel** beside **Refresh Channel**. Paste the new address and choose **Save & Refresh**. If it points to a different channel, OpenTube adds it separately so you keep your history. Use **Refresh Channel** to check just this subscription.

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

Clicking a title or pressing **Enter** uses **Settings → OpenTube → Default playback**. The play button always opens the chooser. Select **In Obsidian** to load the preview, then press play to start. If YouTube blocks the embed, choose **Open in browser**.

![Dave’s Garage in the embedded YouTube preview with Open in browser and Close player controls](screenshots/embed.jpg)

Use your signed-in browser for Premium. On macOS, **DuckDuckGo for Mac** sends the video URL to the installed DuckDuckGo app. Configure Duck Player there. Its settings don't apply to the embedded player. If the app can't open, choose a different player manually.

## Take notes

Choose **… → Video details** on a video card. Expand **Video details · Format and duration** for its description or to correct its format. Enter the timestamp under **Video notes**, separate from the duration field. Write your thought and choose **Create Note** or **Append / Open Note**. For example, `1:23` creates a link starting at 83 seconds.

![A timestamp and comment in the Video notes fields](screenshots/timestamp.jpg)

### Find your note and add a second timestamp

OpenTube saves a Markdown file in `OpenTube/Videos` by default. Its name includes the publication date, title and video ID. Choose **Settings → OpenTube → Video notes folder** to change where new notes go. Existing links keep their original paths.

![A finished packet loss note in reading view with a clickable 1:23 timestamp under Personal Notes](screenshots/note.jpg)

To add another thought, reopen **Video details** for the same video. Enter a new time such as `4:10` and a comment, then select **Append / Open Note**. OpenTube adds the entry at the end of the linked note. You can also use `1:02:03` for longer videos or leave the time blank for plain text.

Keep the `video_id` property intact. OpenTube checks it before updating an existing file. It refreshes managed properties such as `status` and `watch_later`. Write your own observations in the note body.

### View notes in Bases

With Obsidian Bases available, choose **Open Obsidian Base** on the dashboard to view video notes in a table. The table shows notes you've created. Existing Base files stay intact.

![A video note listed by publication date, title and channel in Bases](screenshots/bases.jpg)

### Save a bookmark with OpenMarks

To save the video URL as a bookmark, enable OpenMarks saving in **Settings → OpenTube → Advanced settings** (directly under **OpenTube** in 2.0.1) and press **B** on a video. **OpenMarks plugin only** requires the [Obsidian plugin](https://github.com/ExploitedBlackDuck/OpenMarks). **Auto** can save a standalone Markdown bookmark if the integration isn't available. OpenMarks doesn't automatically index that fallback folder.

Open OpenMarks in the same vault and search for the video title. The bookmark points to the public video. The timestamp and your comments stay in the separate video note.

In 2.4.0, choose **… → Remove bookmark…** or open **Video details**. **Clear saved status** keeps the file. Pressing **B** can find it again. **Delete bookmark file** removes the entire verified bookmark, including edits. Obsidian follows your deletion settings, which can allow permanent deletion. Check the displayed path first. An ordinary note containing the link only offers the first option. Your separate video note and watch history stay in place.

OpenTube tracks moved or deleted bookmark files and checks for missing files when the vault opens. Back up bookmark files separately from the library JSON. Restoring JSON alone won't restore a missing file.

![OpenMarks showing the saved packet loss video in the Dave’s Garage collection](screenshots/openmarks.jpg)

## Back up your library

### Bring your YouTube subscriptions into OpenTube

1. In [Google Takeout](https://takeout.google.com/), select only YouTube and YouTube Music. Under the included data, select only subscriptions and create the export.
2. Unzip the download and find `subscriptions.csv`. OpenTube expects the columns `Channel Id`, `Channel Url` and `Channel Title`. Choose the CSV file itself. Keep the archive private.
3. Open **Import / Export** in OpenTube. Choose the file below the text box, then **Preview import**. Review the new, duplicate and invalid counts. Confirm to add the channels.
4. Choose **Refresh All** to fetch videos. The import runs locally. Refreshing contacts YouTube.

If every row is invalid, check the preview for column, ID and URL counts. Try the original CSV before opening it in a spreadsheet. OpenTube accepts matching HTTP and HTTPS YouTube channel links in the file. It never opens those links during import. If you report a problem, share only the counts, link scheme and app versions. Keep your file and channel names private.

This copies your subscriptions once. You can repeat it to add channels. Unsubscribing on YouTube doesn't remove a channel from OpenTube.

### Back up and restore your library

Choose **Import / Export → Download JSON**. Store it privately and back up your Markdown files separately. To move subscriptions alone, use OPML. If viewing status changes while you're reviewing a backup, OpenTube asks you to preview again before merging.

![Import and export with JSON and OPML downloads, file selection and preview](screenshots/import.jpg)

To restore JSON, select the file, choose **Preview import**, review conflicts and choose **Merge backup**. Local settings and matching statuses stay in place by default. To replace statuses, enable overwrite and preview again. If saving fails, keep the vault open, try **Retry save** and export a backup.

Before bulk edits, removals, cleanup and library merges, OpenTube verifies a recovery copy. It rotates three files in the plugin folder. Use **Import / Export → Local recovery copies** to preview a merge. Recovery copies omit settings and note contents. Individual status changes and regular checks don't trigger copies.

**Watched video retention** starts at **Keep all**. A shorter period enables manual review of older archived watched entries. Cleanup requires confirmation and protects current entries, Watch Later, linked notes and bookmarks. Earlier backups may still contain removed items.

## Update or remove OpenTube

**Back up first.** Export the library as JSON and copy your notes, bookmarks and any custom Base files separately. Keep a private backup of the vault including its configuration folder. The default plugin folder is `.obsidian/plugins/opentube/`. It holds `data.json` and any local recovery copies.

### Update a manual installation

1. Unzip the new test kit outside the vault. Close the vault before copying files.
2. In the existing plugin folder, replace only `main.js`, `manifest.json` and `styles.css`. Keep `data.json` and the recovery files. Replacing the entire folder can erase them.
3. Reopen the vault. Check the version in **Settings → Community plugins**. Open the dashboard and verify a channel, a viewing status and a linked note before discarding any backup.

### Disable or uninstall

To pause OpenTube, switch it off in **Settings → Community plugins**. To remove it after backing up, use **Uninstall** for OpenTube there. Treat everything in the plugin folder as disposable during uninstall. Your ordinary Markdown notes outside that folder remain readable. To use the queue again after reinstalling, [merge your JSON backup](#back-up-your-library).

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

## Frequently asked questions

**Do I need a Google account or API key?** No. Follow public channels and take notes without either. Only the optional Google history import needs a key.

**Why do I see about 15 videos instead of 30?** Each public feed typically exposes about 15 recent uploads. Two feeds can overlap. OpenTube keeps earlier discoveries, but it can miss uploads between checks. [Find older videos](#find-older-videos).

**Can I bring my YouTube subscriptions?** Yes. Choose **Import / Export** and preview your subscriptions CSV. Confirm the import, then refresh. This imports channel subscriptions without signing in to YouTube inside OpenTube.

**Can I use YouTube Premium?** Choose **Default browser** and sign in to YouTube there. The embedded player may use a different session. Never paste a password or cookies into OpenTube.

**Does OpenTube block ads?** No. Duck Player is an option in DuckDuckGo for Mac. OpenTube can’t guarantee ad-free playback.

**Can Google see my activity?** Requests for feeds, artwork or playback reach external services. A signed-in browser may also record views. [Check which actions connect](#privacy-and-network-access).

**What works offline?** You can browse previously collected entries, change their status and read or write local notes. New uploads, remote artwork and streaming need a connection.

**What if a creator removes a video?** The entry and your Markdown notes can remain, but the link may stop playing. OpenTube doesn’t archive the video itself.

**Does the queue sync across devices?** OpenTube has no built-in sync. A vault sync service may copy plugin data depending on your settings. A copy of your notes alone won’t transfer your queue. Use [JSON export and merge](#back-up-your-library) to move it manually.

**What survives uninstalling?** Notes in ordinary vault folders remain. Export your queue before uninstalling because the plugin folder can be removed. [See removal steps](#disable-or-uninstall).

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| OpenTube is missing from Community plugins | Check for a nested `opentube/opentube` folder. The three plugin files belong directly in `.obsidian/plugins/opentube/`. Reopen the vault and enable the plugin. |
| A channel looks empty | Choose **All Videos**, clear the search and filters, then check **Channel health**. Try the plain channel handle if the experimental `/videos` feed failed. |
| New uploads don’t appear | Choose **Refresh Channel**. For scheduled checks, keep the vault open, enable automatic refresh and make sure the channel isn’t paused. |
| Cards show names instead of artwork | [Enable remote thumbnails](#show-youtube-thumbnails). Check whether your network permits YouTube images. Local placeholders still work offline. |
| An embedded video won’t play | Choose **Open in browser**. If it also fails there, check whether YouTube still makes the video available to you. |
| A note won’t update | Check the linked file’s location and `video_id`. Restore the matching file from backup if it moved. Avoid changing an unrelated note’s ID. |
| A save fails | Keep the vault open. Try **Retry save** and export a JSON backup before restarting. |

For ordinary bugs, [share a short report](COMMUNITY_TESTING.md). For a possible vulnerability, follow the [security reporting instructions](SECURITY.md).

[Back to setup](../README.md) · [Help test OpenTube](COMMUNITY_TESTING.md)
