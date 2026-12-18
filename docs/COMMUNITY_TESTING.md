# Help test OpenTube 2.0.0 for Obsidian

I’m looking for people who can try one short test in a disposable vault. OpenTube follows public YouTube channels and saves timestamped notes. You don’t need a Google API key or a Google account for the basic workflow.

I’ve verified playback in Obsidian 1.15.1 and Duck Player on one Mac. I’d especially like reports from Windows, Linux, iOS and Android, plus anyone already running Obsidian 1.5.0. Please don’t downgrade your daily vault.

## Get started

This is a test build. Only install code you trust. Use a new local vault without personal files or sync. With the vault closed, copy the supplied opentube folder into .obsidian/plugins/ in that vault. Reopen it and enable OpenTube in Community plugins. If your device can’t install a local plugin easily, skip that test.

Adding a channel or refreshing contacts YouTube. Remote thumbnails and playback can make additional requests. Browser playback may affect watch history. Leave API keys blank. Never enter a password in OpenTube.

[Open the illustrated guide](https://github.com/ExploitedBlackDuck/obsidian-opentube/blob/main/docs/GUIDE.md) for screenshots, troubleshooting and backup instructions.

## Pick one test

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
