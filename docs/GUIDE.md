# Using OpenTube in Obsidian

[60-second walkthrough](../README.md#get-started-in-60-seconds) · [Shortcuts](#keyboard-shortcuts) · [Known limitations](#known-limitations) · [Playback](#choose-a-player) · [Notes](#take-notes) · [Backups](#back-up-your-library) · [Privacy](#privacy-and-network-access) · [Updates and removal](#update-or-remove-opentube) · [FAQ](#frequently-asked-questions) · [Troubleshooting](#troubleshooting)

## Start with one video in 2.4.1

Choose **Paste video link** to take notes without following a channel. The embedded player can capture time. Use manual timestamps with external players. See [capture shortcuts and draft storage](PREVIEW.md#choose-a-capture-shortcut) and [transcript search](TRANSCRIPTS.md). Import only captions you have permission to keep.

Try [David Bombal’s video on VLANs](https://www.youtube.com/watch?v=1qBOZInykM0). Copy the link into **Paste video link** and choose **Play in Obsidian**.

Choose **Create or open note** if you'd like to write without loading YouTube. You can give the note a title of your own. Paste the same link again to return to it.

These screenshots show OpenTube 2.4.0 on macOS. The examples use public videos and fictional test data. See [where controls moved](#where-to-find-controls-in-241) if you’re upgrading.

### First-time setup in 2.4.1

The welcome screen shows three steps for taking your first note. You can skip setup and paste a video link right away. To see the walkthrough again, open **Settings → OpenTube → Guided setup → Next**. Close the window to leave your preferences unchanged.

The main settings page covers thumbnails, playback, automatic refresh, the notes folder, the capture shortcut and the dashboard layout. Choose **Advanced settings** for network limits, filters, drafts, cleanup, Bases and OpenMarks. On older versions of Obsidian, expand **Advanced settings** at the bottom of the page.

### Where to find controls in 2.4.1

- Choose **Paste video link → Play in Obsidian**. Start the video, click **Capture time**, write a thought and choose **Save note**.
- On a card, use **Note** to create or open its Markdown note. The clock toggles **Watch Later**. Choose **…** for **Video details**, viewing status or OpenMarks when enabled.
- Beside **Refresh All**, choose **…** for transcript search, channel health, import and export, Bases or clearing New badges. Failed checks add a retry option.
- **New** and **Continue watching** are in the library sidebar. Use the panel button beside the heading if the sidebar is hidden.

## Show YouTube thumbnails

In 2.4.1, switch on **YouTube thumbnails** on the welcome screen or at the bottom of the video grid or list. This saves the choice immediately. Images come from `i.ytimg.com`. The switch starts off and works independently of automatic refresh.

You can also open **Settings → OpenTube** and turn on **Load remote thumbnails**. Return to the dashboard and select a channel to see its videos. Press **V** if you’d like to switch from the list to the grid.

![David Bombal’s channel with YouTube thumbnails turned on](screenshots/thumbnails-240.jpg)

OpenTube starts with thumbnails off because loading them contacts YouTube’s image servers. If a card shows a channel name instead of an image, check the switch below the videos. If it’s already on, check your connection. A missing feed image falls back to the standard YouTube thumbnail. Fictional demo videos don’t have YouTube artwork. The demo grid under **Organize your queue** shows the local placeholders.

## Organize your queue

Open **Unwatched Queue** to decide what to watch. The panel button beside the heading shows or hides your library. Use **New collection** to group channels by topic. Select a channel to see its videos.

![The 2.4.0 dashboard shows demo channels in nested collections and local thumbnail placeholders](screenshots/grid-240.jpg)

Press **V** to switch between the grid and compact list. **Continue watching** lists videos you marked **Watching**. You control the status yourself. OpenTube doesn't record playback position.

In the compact list, use the controls on the right of each row to play a video, open its note or save it for later.

### Save a video for later

Select a video and press **L**, or click its clock button. Open **Watch Later** in the sidebar to find it again. Use the same control to remove it from that list. The video stays in your library.

Choose **All Videos** to include videos outside Watch Later.

## Change a subscription

### Development preview in 2.5.0-beta.3

In channel settings, add a channel to both Tech and its Python subcollection. The Tech total counts each video once. Remove a membership to leave just one group. This keeps the subscription and its history.

To see tutorials without product reviews, enter `tutorial, lesson` in **Include title terms** and `review` in **Exclude title terms**. Matching ignores capitalization. Either include term is enough. Exclusions win if a title matches both lists. Choose **Preview filter** and check the counts before saving. Leave both fields blank to clear the rules.

Videos with notes, viewing progress, course membership or saved status stay visible under automatic rules. Use **Keep video** or **Hide video** for an exception. Open **Hidden** to review the list. Choose **Reset visibility override** to apply the rules again.

### Subscription settings

To follow a new source, select **+ Channel or playlist**. Paste a handle, channel URL or public playlist link. Choose a collection and select **Add & Refresh**.

![Add a public channel or playlist and choose a collection](screenshots/follow-240.jpg)

Select a channel, then choose **… → Edit channel** beside **Refresh Channel**. Paste the new address and choose **Save & Refresh**. If it points to a different channel, OpenTube adds it separately so you keep your history. Use **Refresh Channel** to check just this subscription.

Choose a refresh interval and **Save only**. Enable automatic checks in OpenTube settings. Startup checks and notifications are separate options. Paused channels skip scheduled checks.

## Find older videos

A plain channel URL uses the usual uploads feed. A URL ending in `/videos` or **Exclude YouTube Shorts** selects an experimental long-form playlist. It can be unavailable. The results may differ from YouTube's Videos tab. Switching feeds keeps existing entries.

- **Check both public feeds** normally checks the long-form feed after a successful regular check. OpenTube removes duplicates. Extra history starts as Unwatched without new-upload alerts.
- Under **Edit channel → More history**, choose **Check feed** to try the other feed once. Frequent uploads can fall between checks.
- For older entries, paste CSV rows under the supplied header. Use `video_id,title,published,format,duration` with dates like `2026-11-24`. Format and duration are optional. Reimporting preserves status.
- The optional Google API import can fetch additional uploads including Shorts. You can skip it.

If a check fails, open **Channel health**. Verify the channel address and connection, then choose **Retry**. Saved videos remain available. Use **Retry failed** for all eligible failures.

## Search and update several videos

Press **/** to search. Filter by format, date or status. Format labels are estimates. **Live** can include recordings. Correct a label in **Video details**. Choose **Save search**, enter a name and reopen it from the library to see current results.

Choose **Select** and check the rows you want. **Loaded** selects the current page. **All matches** can include unloaded results. Check the count before choosing an action and pressing **Apply**. Choose **Done** to leave selection mode.

## Choose a player

Choose **Play with…** for one video or set **Default playback** to **Ask every time**. **Copy link** copies the public URL without opening a player.

Clicking a title or pressing **Enter** uses **Settings → OpenTube → Default playback**. The play button always opens the chooser. Select **In Obsidian** to load the preview, then press play to start. If YouTube blocks the embed, choose **Open in browser**.

Use your signed-in browser for Premium. For Duck Player, choose **Copy link** and paste it into DuckDuckGo. If DuckDuckGo is your default browser, choose **Default browser**. Version 2.4.1 changes the old Mac shortcut to **Ask every time**.

## Take notes

### Capture a moment while watching

1. Choose **Play in Obsidian** from a pasted link or choose **In Obsidian** from a video's play menu. Start playback.
2. Choose **Capture time** when you hear something useful. Write your thought and choose **Save note**. OpenTube reuses the note's tab if it's already open.
3. Expand [Saved moments](PREVIEW.md#jump-to-a-saved-moment) and select a time to replay that part. Your draft keeps its original timestamp. Capture again if you want the new time.

![The 2.4.0 note box with Capture time and Save note below the video](screenshots/player-240.jpg)

Click inside the note box. Press **Cmd + Shift + Enter** on Mac or **Ctrl + Shift + Enter** on Windows and Linux to capture. Press **Cmd + Enter** or **Ctrl + Enter** to save. You can [change the capture shortcut](PREVIEW.md#choose-a-capture-shortcut).

Save before closing your vault or reloading the plugin. Drafts stay in memory by default. On Obsidian 1.8.7 or later, you can [enable local draft recovery](PREVIEW.md#recover-a-draft-after-restart).

Want to quote the speaker? [Search imported captions while watching](TRANSCRIPTS.md#search-while-watching). Use **Jump to** to hear the line again or **Quote** to save it with a link.

### Enter a time manually

Use this method with a browser or Duck Player. OpenTube can't read the clock in an external player.

Choose **… → Video details** on a video card. Expand **Video details · Format and duration** for its description or to correct its format. Enter the timestamp under **Video notes**, separate from the duration field. Write your thought and choose **Create Note** or **Append / Open Note**. For example, `1:23` creates a link starting at 83 seconds.

### Find your note and add a second timestamp

OpenTube saves a Markdown file in `OpenTube/Videos` by default. For a subscription video, the filename includes the publication date, title and video ID. For a standalone video, keep the name `YouTube - VIDEO_ID.md` so OpenTube can find it again. Choose **Settings → OpenTube → Video notes folder** to change where new notes go. Existing links keep their original paths.

To add another thought, reopen **Video details** for the same video. Enter a new time such as `4:10` and a comment, then select **Append / Open Note**. OpenTube adds the entry at the end of the linked note. You can also use `1:02:03` for longer videos or leave the time blank for plain text.

Keep the `video_id` property intact. OpenTube checks it before updating an existing file. It refreshes managed properties such as `status` and `watch_later`. Write your own observations in the note body.

### Four ways to use timestamped notes

These examples show what you might write after capturing a time. Type your own words in the note box. OpenTube adds the time link when you save.

| If you're watching | Try this | Example note |
| --- | --- | --- |
| A lecture | Turn a definition into a question. Revisit it with **Saved moments**. | 03:12 · Why does light bend as it passes through warm air? |
| A research interview | [Quote a passage](TRANSCRIPTS.md#find-and-quote-a-passage) and add your interpretation separately. | 12:08 · The speaker describes a pilot study. Check the sample size in the paper. |
| A networking lab | Capture the step just before a configuration change. | 01:23 · Compare the sender and receiver packet captures before changing the firewall rule. |
| A cooking video | Mark the visual cue that tells you when to move on. | 06:45 · Stop whisking when the sauce coats the back of a spoon. |

### View notes in Bases

With Obsidian Bases available, choose **Open Obsidian Base** on the dashboard to view video notes in a table. The table shows notes you've created. Existing Base files stay intact.

### Save a bookmark with OpenMarks

To save the video URL as a bookmark, enable OpenMarks saving in **Settings → OpenTube → Advanced settings** and press **B** on a video. **OpenMarks plugin only** requires the [Obsidian plugin](https://github.com/ExploitedBlackDuck/OpenMarks). **Auto** can save a standalone Markdown bookmark if the integration isn't available. OpenMarks doesn't automatically index that fallback folder.

Open OpenMarks in the same vault and search for the video title. The bookmark points to the public video. The timestamp and your comments stay in the separate video note.

In 2.4.1, choose **… → Remove bookmark…** or open **Video details**. **Clear saved status** keeps the file. Pressing **B** can find it again. **Delete bookmark file** removes the entire verified bookmark, including edits. Obsidian follows your deletion settings, which can allow permanent deletion. Check the displayed path first. An ordinary note containing the link only offers the first option. Your separate video note and watch history stay in place.

OpenTube tracks moved or deleted bookmark files and checks for missing files when the vault opens. Back up bookmark files separately from the library JSON. Restoring JSON alone won't restore a missing file.

## Back up your library

### Bring your YouTube subscriptions into OpenTube

From **Unwatched Queue**, open **…** beside **Refresh All** and choose **Import / Export**. You can also open this dialog to export or restore a backup.

1. In [Google Takeout](https://takeout.google.com/), select only YouTube and YouTube Music. Under the included data, select only subscriptions and create the export.
2. Unzip the download and find `subscriptions.csv`. OpenTube expects the columns `Channel Id`, `Channel Url` and `Channel Title`. Choose the CSV file itself. Keep the archive private.
3. Open **Import / Export** in OpenTube. Choose the file below the text box, then **Preview import**. Review the new, duplicate and invalid counts. Confirm to add the channels.
4. Choose **Refresh All** to fetch videos. The import runs locally. Refreshing contacts YouTube.

If every row is invalid, check the preview for column, ID and URL counts. Try the original CSV before opening it in a spreadsheet. OpenTube accepts matching HTTP and HTTPS YouTube channel links in the file. It never opens those links during import. If you report a problem, share only the counts, link scheme and app versions. Keep your file and channel names private.

This copies your subscriptions once. You can repeat it to add channels. Unsubscribing on YouTube doesn't remove a channel from OpenTube.

### Choose a backup

| What to save | What it preserves | What to remember |
| --- | --- | --- |
| **Download OPML** | Subscriptions and nested collections | Use this for a feed reader. It leaves out videos, viewing history, settings and notes. |
| **Download JSON** | Subscriptions, collections, saved searches, video details, viewing status, Watch Later and settings | Merging keeps the destination’s settings. File links don’t include the contents of notes, transcripts, bookmarks or Bases. |
| **Full vault copy** | All files you copy, including Markdown, transcripts, bookmarks, Bases and attachments | Include the hidden configuration folder, normally `.obsidian`, to preserve the installed plugin, settings, library and recovery copies. Keep a separate copy outside your synced folder. |

**Save unfinished notes first.** Optional [draft recovery](PREVIEW.md#recover-a-draft-after-restart) uses this device's app storage. None of these three methods includes those local drafts. Store copies privately because they can reveal subscriptions and viewing history.

### Back up and restore your library

Choose **Import / Export → Download JSON**. Store it privately and back up your Markdown files separately. To move subscriptions alone, use OPML. If viewing status changes while you're reviewing a backup, OpenTube asks you to preview again before merging.

![Import and export options with Download JSON, Download OPML, file selection and Preview import](screenshots/backup-240.jpg)

To restore JSON, select the file, choose **Preview import**, review conflicts and choose **Merge backup**. Local settings and matching statuses stay in place by default. To replace statuses, enable overwrite and preview again. If saving fails, keep the vault open, try **Retry save** and export a backup.

In 2.5.0-beta.3, the JSON preview lists differences in title filters and collection memberships separately. A merge keeps existing channels as you last edited them, even if you cleared all the rules or removed all the memberships. New channels get the settings in the backup. To replace existing assignments and filters, enable **Restore existing channel filters and collections on JSON import** and preview again. If you edit a channel after previewing, start a new preview before merging.

Before bulk edits, removals, cleanup and library merges, OpenTube verifies a recovery copy. It rotates three files in the plugin folder. Use **Import / Export → Local recovery copies** to preview a merge. Recovery copies omit settings and note contents. Individual status changes and regular checks don't trigger copies.

**Watched video retention** starts at **Keep all**. A shorter period enables manual review of older archived watched entries. Cleanup requires confirmation and protects current entries, Watch Later, linked notes and bookmarks. Earlier backups may still contain removed items.

## Update or remove OpenTube

**Back up first.** Export the library as JSON and copy your notes, bookmarks and any custom Base files separately. Keep a private backup of the vault including its configuration folder. The default plugin folder is `.obsidian/plugins/opentube/`. It holds `data.json` and any local recovery copies.

### Update through Community plugins

Open **Settings → Community plugins**. Choose **Check for updates** and update OpenTube. Verify the installed version. Open a channel and a linked note to check that your library carried over. Keep your backup because older versions can't read playlist subscriptions.

### Update a manual installation

1. Download the three plugin files from the [2.4.1 release](https://github.com/ExploitedBlackDuck/obsidian-opentube/releases/tag/2.4.1). Close the vault before copying files.
2. In the existing plugin folder, replace only `main.js`, `manifest.json` and `styles.css`. Keep `data.json` and the recovery files. Replacing the entire folder can erase them.
3. Reopen the vault. Check the version in **Settings → Community plugins**. Open the dashboard and verify a channel, a viewing status and a linked note before discarding any backup.

### Roll back an update

Older versions can’t read playlist subscriptions. Use the plugin and library from the **same pre-update backup**. Installing an old plugin over newer data can put your library at risk.

1. Save drafts to Markdown. If saving fails, copy the text and time into a separate note. Pause vault sync on all devices and close the vault.
2. Keep an untouched copy of the current vault, including its configuration folder. You'll need it for work done since the update.
3. Restore the full pre-update vault to a **different local folder** outside sync. Before opening it, verify that the backup includes the old `.obsidian/plugins/opentube/` folder with `main.js`, `manifest.json`, `styles.css` and `data.json`. Adjust the path for a custom configuration folder.
4. Open the restored copy with sync off. Verify the version in **Settings → Community plugins**. Check a channel, a watched video and a linked note.
5. Compare the two copies. Bring over new or edited Markdown and attachments carefully. Keep the older plugin's data files together. Confirm which copy you'll use before reconnecting sync.

If you only have JSON or OPML, you can’t recreate the entire previous vault from it. Keep the original vault intact. [Preview a merge](#back-up-and-restore-your-library) in a separate vault with a compatible version or [report the problem](COMMUNITY_TESTING.md) before downgrading.

### Disable or uninstall

To pause OpenTube, switch it off in **Settings → Community plugins**. To remove it after backing up, use **Uninstall** for OpenTube there. Treat everything in the plugin folder as disposable during uninstall. Your ordinary Markdown notes outside that folder remain readable. To use the queue again after reinstalling, [merge your JSON backup](#back-up-your-library).

## Privacy and network access

- Channel resolution and feed checks contact `www.youtube.com`. A channel ID skips the handle lookup. Subscription imports can run locally.
- Remote thumbnails load from YouTube image hosts such as `i.ytimg.com`. Turn them off to use local placeholders.
- Embedded playback loads `youtube-nocookie.com` on demand. Google can receive requests and show ads. External playback uses your chosen browser and may affect its history.
- Optional history import sends a one-time API key in a request header to `www.googleapis.com`. OpenTube doesn't save it. Never enter a Google password.
- OpenMarks controls its own favicon requests. Sync software may copy plain-text plugin data, exports and recovery files to other devices.

Open **Privacy and activity** for session counts. They reset when the plugin reloads. Thumbnail totals can include cached images. The counters don't measure traffic inside a browser or player.

![Privacy and activity shows session counts and draft storage status](screenshots/privacy-240.jpg)

## Keyboard shortcuts

### Dashboard

Click inside the dashboard, outside any text field. The video actions apply to the selected card or row. Press **?** to open the shortcut list.

| Key | Action |
| --- | --- |
| **J** or **↓** | Select the next video. |
| **K** or **↑** | Select the previous video. |
| **Enter** or **O** | Open the selection with your preferred player. |
| **W** | Toggle Watched. |
| **P** | Toggle Watching. This changes the label without pausing playback. |
| **U** | Mark the video unwatched. |
| **L** | Add to or remove from Watch Later. |
| **N** | Create or open the linked Markdown note. |
| **B** | Save a bookmark when [OpenMarks saving](#save-a-bookmark-with-openmarks) is enabled. |
| **V** | Switch between the grid and compact list. |
| **R** | Refresh feeds. This contacts YouTube. |
| **/** | Focus search. |
| **Esc** | Clear the query while typing in search. |

### Player note box

Click in the note box first. The YouTube player handles its own keys when it has focus.

| Action | Mac | Windows and Linux |
| --- | --- | --- |
| Capture the current time | Cmd + Shift + Enter | Ctrl + Shift + Enter |
| Save the note | Cmd + Enter | Ctrl + Enter |
| Alternate capture shortcut, if selected | Cmd + Shift + Y | Ctrl + Shift + Y |

In **Settings → OpenTube → Capture time shortcut**, choose the alternate shortcut or **Button only**. Reopen the player after changing the setting. The save shortcut still works in either mode.

## Large libraries

**How many videos can OpenTube handle?** We haven't established a maximum. The largest library we used in Obsidian had **43,950 videos across 1,465 channels**. The dashboard ran for an hour on a Mac with Obsidian 1.15.1 using fictional data. Remote thumbnails and network refreshes were off. We saw no new Obsidian crash report during that run.

A separate offline test saved and restored **500,000 video records** outside Obsidian. The backup was about 371 MB and the test process peaked at 3,332 MiB. That figure includes generating the data and holding two libraries. It can't predict how fast the dashboard will feel or how long a large refresh will take. [Read the test results](TEST_REPORT.md).

If you're importing hundreds of subscriptions, export your current library first. Preview the import and check the counts. Leave scheduled checks and thumbnails off while you try a few individual channels. Check **Channel health** before refreshing everything.

## Known limitations

| Area | What to expect |
| --- | --- |
| Compatibility | OpenTube 2.4.1 is desktop only. The minimum is Obsidian 1.7.2. We checked its API declarations. The oldest desktop runtime we tested was 1.7.4. |
| Feeds | Public feeds show recent entries. They may overlap or miss older uploads. The experimental Shorts filter can differ from YouTube's Videos tab. |
| Playback | Some creators restrict embedding. Use **Open in browser** and enter timestamps manually. OpenTube doesn't download videos or block ads. |
| Notes | Save drafts before closing the vault. Recovery is optional and device-specific. A deleted YouTube video can leave a timestamp link that no longer plays. |
| Saved moments | The panel reads notes up to 2 MiB. If you edit a note, reopen the panel to refresh it. The Markdown links still work independently. |
| Transcripts | Supply captions yourself. Imports accept up to 2 MB and 20,000 passages. Untimed text is searchable but can't jump to a specific moment. |
| Subscriptions | Takeout and PocketTube imports run once. OpenTube doesn't sync account changes. In beta.3 a new PocketTube channel keeps all its groups. Existing subscriptions keep their local assignments. |
| Language and citations | Some German interface text still appears in English. OpenTube can insert citation keys but doesn't validate them against Zotero. |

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
