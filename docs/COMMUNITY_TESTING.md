# Help test the OpenTube 2.4.0 desktop candidate for Obsidian

I’m looking for people who can try one short test in a disposable vault. OpenTube follows public YouTube channels and saves timestamped notes. You don’t need a Google API key or a Google account for the basic workflow.

I’ve verified embedded playback on one Mac with Obsidian 1.15.1. Duck Player was tested on an earlier build. I’d especially like reports from Windows and Linux, plus anyone already running Obsidian 1.7.4 or the 1.7.2 early-access build. Please include your exact Obsidian version. Please don’t downgrade your daily vault.

## Get started

This version runs on desktop only. Only install code you trust. Use a new local vault without personal files or sync. With the vault closed, copy the supplied opentube folder into .obsidian/plugins/ in that vault. Reopen it and enable OpenTube in Community plugins. If your device can’t install a local plugin easily, skip that test.

Adding a channel or refreshing contacts YouTube. Remote thumbnails and playback can make additional requests. Browser playback may affect watch history. Leave API keys blank. Never enter a password in OpenTube.

[Open the illustrated guide](https://github.com/ExploitedBlackDuck/obsidian-opentube/blob/main/docs/GUIDE.md) for screenshots, troubleshooting and backup instructions.

## Check Takeout on Windows 11 with Obsidian 1.15.1

Choose the original subscriptions.csv from your Takeout export and select **Preview import**. Check the counts before confirming. Close the dialog to leave your library unchanged. If every row fails, report the three rejection counts, OpenTube version and whether the channel links begin with HTTP or HTTPS. Please keep the file, screenshots of the preview and channel details private.

## Test a restore offline in about two minutes

Use the test kit’s `fictional-library.json` in an empty disposable vault. Leave remote thumbnails and scheduled checks off. These channels are fictional, so skip refresh and playback. Keep the sample outside the installed plugin folder.

1. Choose **Import library** and select the sample. Choose **Preview import**. Expect four new channels, 11 new videos and zero conflicts. Merge and check **All Videos** for 11 entries.
2. Choose **Watch Later** and use the clock to remove “Designing Lock-Free Ring Buffers from First Principles”. Open **… → Import / Export** beside **Refresh All**. Preview the same file again. Expect zero new videos and one conflict.
3. Leave overwrite off and merge. The video should stay out of **Watch Later**. Repeat with overwrite on and preview again before merging. The video should return.
4. Reopen the test vault. Check for 11 videos and one copy of the ring buffers video. Report any difference. Use a separate clean vault for live channel tests.

## Try the main workflow first

1. Open OpenTube. Use **Paste video link** to open a public video in Obsidian. No subscription is required.
2. Pause, choose **Capture time**, write a short thought and save it. Check that **Saved moments** jumps back to the same second.
3. Restart the test vault. Paste the same link and choose **Create or open note**. Check for one entry and one note tab. Report any unexpected duplicate, missing text or error.
4. Optionally import captions you have permission to use. Find a phrase, quote it once and check its source link. Close the player and confirm the quote remains in Markdown.

Drafts are session-only by default. Optional recovery stores plain text on the device. Use fictional content. PocketTube import is experimental. Use a disposable group and keep the backup private.

## Check thumbnails with a real channel

If you’re comfortable contacting YouTube, add a public channel. Look below the videos for **YouTube thumbnails**. Turn it on and check two familiar images. Switch between grid and list, then reopen the vault. Check that your choice was saved. Turn it off and confirm the images disappear. The fictional library can't test image availability.

## Check the German import dialog

If you already use Obsidian in German, open **Import und Export** in a disposable vault and preview the fictional JSON sample. Look for **Importvorschau** and **Sicherung zusammenführen**. Can you tell which status changes the merge will keep? Report unclear wording and any clipped labels. Please leave real library data out of screenshots.

## Pick one additional test

1. **Channel refresh.** Add a public channel by handle. Compare the newest regular upload with YouTube’s Videos tab. Refresh twice. Report the count, duplicates and any missing newest upload. Identify Shorts or live streams separately. You can omit the channel name.
2. **Playback.** Choose Play with… and cancel. Confirm that no player opens. Then choose In Obsidian and start a video. Does the timeline advance? Close it and check that audio stops. If it fails, record the error number and try Open in browser. On Mac, optionally try DuckDuckGo and tell me whether Duck Player actually opened.
3. **Premium.** If you already use Premium, try Default browser with your usual signed-in profile. Compare it with opening the same public video directly. Don’t change account settings. A single ad-free video can’t establish Premium support.
4. **Notes and restart.** Open Video details, enter 1:23 and a short test comment, and create a note. Check the link ends in &t=83s. Mark the video watched. Reopen the vault and confirm the status and comment survived. On small screens, mention any controls you couldn’t reach.
5. **Backup.** In a disposable vault, export a test library as JSON. Preview and merge it in a second empty test vault. Compare counts. Change one status, then preview the same file again. Check that keeping local status and overwriting it give different results. Markdown notes need a separate copy.
6. **Thumbnails and privacy.** Start with thumbnails off. Confirm you see channel placeholders. Turn on **Load remote thumbnails** in **Settings → OpenTube**. Compare the grid and compact list with **V**. Turn thumbnails off again and check that the placeholders return.

## Reply with a short report

[Share a non-sensitive test result on GitHub](https://github.com/ExploitedBlackDuck/obsidian-opentube/issues).

- Which OS, Obsidian version and OpenTube version did you use?
- Which test and player did you try?
- What happened, what did you expect, and did it repeat?
- If it failed, what error code appeared and did a fallback work?

Success reports help too. Please leave out private channel lists, account names, credentials, cookies, API keys, vault paths, logs, data.json and backups. Crop and redact screenshots. For security concerns, [follow the private reporting instructions](https://github.com/ExploitedBlackDuck/obsidian-opentube/blob/main/docs/SECURITY.md).
