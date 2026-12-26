# OpenTube for Obsidian

> The [2.5.0-beta.3 prerelease](https://github.com/ExploitedBlackDuck/obsidian-opentube/releases/tag/2.5.0-beta.3) is available for desktop. Try [course imports](docs/COURSES.md) in a separate test vault. The stable release is 2.4.1.

**Watch a video. Capture a moment. Save your knowledge.**

OpenTube works inside your existing Obsidian vault. A timestamp in your Markdown note takes you back to the moment you wanted to remember. Your notes stay readable even if you remove the plugin. You don't need a Google account or API key.

> **Obsidian desktop only.** This guide covers **OpenTube 2.4.1**. Check your installed version in **Settings → Community plugins**. [Back up before updating](docs/GUIDE.md#update-or-remove-opentube). If you used the Mac DuckDuckGo shortcut, OpenTube will now ask where to play each video.

[Changes in 2.4.1](docs/RELEASE_NOTES_2.4.1.md) · [Install](#install-opentube) · [60-second walkthrough](#get-started-in-60-seconds) · [Explore features](#explore-opentube-241) · [Illustrated guide](docs/GUIDE.md) · [Shortcuts](docs/GUIDE.md#keyboard-shortcuts) · [Limits](docs/GUIDE.md#known-limitations) · [Troubleshooting](docs/GUIDE.md#troubleshooting)

![OpenTube 2.4.0 shows three David Bombal videos with thumbnails, play buttons and note controls](docs/screenshots/thumbnails-240.jpg)

*For artwork like this, turn on **YouTube thumbnails** below the videos. [Thumbnails start off for privacy](docs/GUIDE.md#show-youtube-thumbnails).*

## Get started in 60 seconds

After [installation](#install-opentube), try one video you already know. You can leave all settings at their defaults.

1. Open the command palette with **Command + P** on Mac or **Ctrl + P** on Windows and Linux. Run **OpenTube: Open dashboard**.
2. Choose **Paste video link**. Paste a YouTube URL and select **Play in Obsidian**. You can skip subscribing.
3. Start playback. When you hear something worth keeping, choose **Capture time**. Write your thought and choose **Save note**.

![The player’s note box with a timestamp field, Capture time, space for a thought and Save note](docs/screenshots/player-240.jpg)

Open **Saved moments** to jump back while watching. Later, open the Markdown file in `OpenTube/Videos` and follow the timestamp. For example, a networking note might read “1:23 · Where do the packets disappear? Compare both captures.” The time is clickable.

[See examples for studying, research, technical training and cooking](docs/GUIDE.md#four-ways-to-use-timestamped-notes).

In an external player, [enter the time manually](docs/GUIDE.md#take-notes) in **Video details**.

## Install OpenTube

The plugin declares **Obsidian 1.7.2 or later**. We tested on macOS with Obsidian 1.15.1. Automated desktop checks passed on Windows Server 2022 and Ubuntu 22.04 with Obsidian 1.7.4 and 1.15.1. We haven't run the 1.7.2 desktop build. [See the test results](docs/TEST_REPORT.md).

Already installed? [Update or remove OpenTube safely](docs/GUIDE.md#update-or-remove-opentube).

In **Settings → Community plugins → Browse**, search for **OpenTube**. If search comes up empty, try [Add to Obsidian on the official listing](https://community.obsidian.md/plugins/opentube) from your desktop. Select **Install** and then **Enable**.

<details>
<summary>Install 2.4.1 manually</summary>

1. Download `main.js`, `manifest.json` and `styles.css` from the [2.4.1 release](https://github.com/ExploitedBlackDuck/obsidian-opentube/releases/tag/2.4.1). Skip the source archives.
2. Close the vault. For a new installation, create `.obsidian/plugins/opentube/` in the vault and put those three files directly inside it. On Mac, press **Command + Shift + .** in Finder to show hidden folders.
3. If you already use OpenTube, [back up and update in place](docs/GUIDE.md#update-or-remove-opentube). Keep `data.json` and recovery files.
4. Reopen the vault and enable **OpenTube** in **Settings → Community plugins**.

</details>

## Follow your first channel

1. Open the dashboard. Choose **+ Channel or playlist**.
2. Paste a handle such as `@davidbombal` or a YouTube channel URL. You can also paste a public playlist URL to follow just one series.
3. Select **Add & Refresh**. This contacts YouTube immediately. Choose **All videos** to see everything you've collected.

![Follow a channel or playlist in OpenTube 2.4.0](docs/screenshots/follow-240.jpg)

**Want new uploads automatically?** Choose **Refresh All** for a one-time check or enable automatic checks in **Settings → OpenTube**. Checks run while the vault is open. New vaults start with manual checks and remote thumbnails turned off. Enable **Load remote thumbnails** if you'd like pictures instead of channel names.

**Seeing about 15 videos?** Each public feed usually contains about 15 recent uploads. OpenTube checks two overlapping feeds by default. You might see fewer than 30 unique videos. OpenTube keeps earlier discoveries, so your library can grow over time. [Learn how to add older videos](docs/GUIDE.md#find-older-videos).

## Explore OpenTube 2.4.1

| What you'd like to do | Where to start |
| --- | --- |
| Get oriented | Replay [guided setup](docs/GUIDE.md#first-time-setup-in-241) or try the [German interface preview](docs/PREVIEW.md#german-preview). |
| Organize subscriptions | [Group channels in nested collections](docs/GUIDE.md#organize-your-queue), switch between grid and list, favorite channels or [pause a feed](docs/GUIDE.md#change-a-subscription). |
| Decide what to watch | Use Watch Later, New and Continue watching. [Filter, save searches and update several videos](docs/GUIDE.md#search-and-update-several-videos) at once. [Keyboard shortcuts](docs/GUIDE.md#keyboard-shortcuts) speed up review. |
| Manage updates | [Check channel health](docs/GUIDE.md#find-older-videos), retry failures, schedule refreshes or load older uploads. Viewing status stays local. |
| Choose a player | [Play in Obsidian, use your default browser or copy a link](docs/GUIDE.md#choose-a-player). For Premium, use your signed-in browser. OpenTube doesn't accept passwords, import cookies or block ads. |
| Capture ideas | [Customize the capture shortcut](docs/PREVIEW.md#choose-a-capture-shortcut), reopen an existing note, revisit saved moments or enable [local draft recovery](docs/PREVIEW.md#recover-a-draft-after-restart). |
| Find a quote | [Paste captions or import TXT, SRT or VTT](docs/TRANSCRIPTS.md). Search one video or your saved transcripts. Jump to a timed match or quote a passage with its source. |
| Organize research | [Insert an existing citation key](docs/PREVIEW.md#find-a-passage-again) or [browse video notes in Bases](docs/GUIDE.md#view-notes-in-bases). Citation keys aren't checked against Zotero. |
| Save a bookmark | [Use OpenMarks or a Markdown bookmark](docs/GUIDE.md#save-a-bookmark-with-openmarks). Check moved or missing bookmarks before saving another copy. |
| Bring your subscriptions | Preview a [Google Takeout CSV](docs/GUIDE.md#bring-your-youtube-subscriptions-into-opentube) or try [experimental PocketTube group import](docs/PREVIEW.md#pockettube-import-experimental). These are one-time imports. |
| Move or recover your library | [Export subscriptions as OPML or back up the library as JSON](docs/GUIDE.md#back-up-and-restore-your-library). Preview changes before restoring. |

![Searching imported captions for airflow finds a passage at 1:23 with options to extract it or open Markdown](docs/screenshots/match-240.jpg)

[Try the illustrated transcript example](docs/TRANSCRIPTS.md#find-a-word-across-videos). 2.4.1 and beta.2 use manual import. [Optional desktop caption downloads](docs/TRANSCRIPTS.md#optional-desktop-downloads-in-development) are available in beta.3.

Managing a large collection? Read [what we tested with 43,950 videos](docs/GUIDE.md#large-libraries) before importing your subscriptions.

## Privacy and backups

OpenTube stores your queue in the vault. It doesn’t collect analytics or download videos for offline viewing.

| When you… | What connects and why |
| --- | --- |
| Add or refresh a channel or playlist | YouTube resolves the subscription and supplies recent uploads. Scheduled and startup checks are off by default. |
| Enable thumbnails | YouTube image servers such as `i.ytimg.com` supply artwork. Thumbnails are off by default. |
| Open a player | The embedded player loads `youtube-nocookie.com`. An external player receives the video link. Google may receive requests in either case. |
| Import older uploads with an API key | Google’s YouTube Data API receives the key and channel request. OpenTube doesn’t save the key. This step is optional. |
| Save to OpenMarks | The optional OpenMarks plugin may request site icons under its own settings. |

[Review network activity and local storage](docs/GUIDE.md#privacy-and-network-access).

[Compare backup options](docs/GUIDE.md#choose-a-backup) or [recover after an update](docs/GUIDE.md#roll-back-an-update). Keep your library exports and recovery copies private. They can include subscriptions and viewing history. Back up your Markdown notes separately.

## Community acknowledgments

Thank you to everyone in r/ObsidianMD who tried OpenTube, described how you take notes or reported problems. Your examples helped us improve [timestamp capture, note tabs and Takeout imports](docs/RELEASE_NOTES_2.4.0.md).

## Help and development

[Illustrated guide](docs/GUIDE.md) · [Testing checklist](docs/COMMUNITY_TESTING.md) · [Report a security concern](docs/SECURITY.md) · [Report a bug](https://github.com/ExploitedBlackDuck/obsidian-opentube/issues) · [Build and release checks](docs/RELEASE.md) · [MIT license](LICENSE)

The optional [OpenMarks plugin for Obsidian](https://github.com/ExploitedBlackDuck/OpenMarks) lets you save videos as bookmarks.
