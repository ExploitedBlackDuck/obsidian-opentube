# OpenTube for Obsidian

> **2.4.0 desktop release candidate.** [See what changed since 2.0.1](docs/RELEASE_NOTES_2.4.0.md). Test in a disposable vault with sync off. [Start with a video link](docs/PREVIEW.md#start-with-a-single-video), [search your imported captions](docs/TRANSCRIPTS.md) or [review the test plan](docs/COMMUNITY_TESTING.md). See [where controls moved in 2.4.0](docs/GUIDE.md#where-to-find-controls-in-240). The public installation steps below still refer to 2.0.1.

OpenTube works inside your existing vault. Follow YouTube channels, keep a watch list and turn a moment in a video into a Markdown note. Your queue stays in your vault. You don't need a Google account or API key.

![OpenTube’s Unwatched Queue in Obsidian with YouTube thumbnails from Dave’s Garage, Paolo fromTOKYO and 3Blue1Brown](docs/screenshots/thumbnails.jpg)

*To see video artwork like this, turn on **Load remote thumbnails** in **Settings → OpenTube**. It’s [off by default for privacy](docs/GUIDE.md#show-youtube-thumbnails).*

**OpenTube 2.0.1 is for Obsidian desktop.** The optional DuckDuckGo shortcut uses a desktop API to open the Mac app. This repository contains the Obsidian plugin. The standalone Rust app is a separate project.

[Install OpenTube](#install-opentube) · [Illustrated guide](docs/GUIDE.md) · [FAQ](docs/GUIDE.md#frequently-asked-questions) · [Troubleshooting](docs/GUIDE.md#troubleshooting) · [Share feedback](docs/COMMUNITY_TESTING.md)

## Install OpenTube

The plugin declares **Obsidian 1.7.2 or later**. We’ve tested it on macOS with Obsidian 1.15.1. We still need reports for 1.7.2, Windows and Linux. [See the test results](docs/TEST_REPORT.md).

Already installed? [Update or remove OpenTube safely](docs/GUIDE.md#update-or-remove-opentube).

In **Settings → Community plugins → Browse**, search for **OpenTube**. If search comes up empty, try [Add to Obsidian on the official listing](https://community.obsidian.md/plugins/opentube) from your desktop. Select **Install** and then **Enable**.

If the listing isn’t available yet, follow these manual installation steps in a new vault without private notes or sync. Only enable code you trust.

1. Download the [2.0.1 test kit](https://github.com/ExploitedBlackDuck/obsidian-opentube/raw/refs/heads/main/release/opentube-test-kit-2.0.1.zip) and unzip it.
2. Close the test vault. Copy the whole `opentube` folder into `.obsidian/plugins/` inside that vault. Create the plugins folder if needed. On Mac, press **Command + Shift + .** in Finder to show hidden folders.
3. Check that `.obsidian/plugins/opentube/` contains `main.js`, `manifest.json` and `styles.css` directly.
4. Reopen the vault. Go to **Settings → Community plugins**, allow community plugins and enable **OpenTube**.

## Follow your first channel

1. Open the command palette with **Command + P** on Mac or **Ctrl + P** on Windows and Linux. Run **OpenTube: Open dashboard**.
2. Select **+ Channel**. Paste a handle such as `@DavesGarage` or a YouTube channel URL.
3. Select **Add & Refresh**. This contacts YouTube immediately. Choose **All videos** to see everything you've collected.

![Adding a channel by handle with the optional Shorts filter](docs/screenshots/channel.jpg)

**Want new uploads automatically?** Choose **Refresh All** for a one-time check or enable automatic checks in **Settings → OpenTube**. Checks run while the vault is open. New vaults start with manual checks and remote thumbnails turned off. Enable **Load remote thumbnails** if you'd like pictures instead of channel names.

**Seeing about 15 videos?** Each public feed usually contains about 15 recent uploads. OpenTube checks two overlapping feeds by default. You might see fewer than 30 unique videos. OpenTube keeps earlier discoveries, so your library can grow over time. [Learn how to add older videos](docs/GUIDE.md#find-older-videos).

## Watch and take notes

- Click a title to use your preferred player. It starts as your default browser. The play button always lets you choose a player, including **In Obsidian** or DuckDuckGo for Mac. If a video won't play inside Obsidian, use your browser.
- For **YouTube Premium**, sign in to YouTube in your default browser. OpenTube doesn't accept passwords, import cookies or block ads. Embedded playback and Duck Player don't guarantee ad-free viewing or anonymity.
- Open **Video details**, enter a timestamp like `1:23` and write a comment. Choose **Create Note** or **Append / Open Note**. The link takes you back to that moment.
- Press **L** to save a selection for later or **W** to toggle watched status. Your status doesn't sync with YouTube.

![A finished Obsidian note with a clickable 1:23 link and a packet loss troubleshooting question](docs/screenshots/note.jpg)

You’ll find your Markdown notes in `OpenTube/Videos` by default. You can read and edit them even after removing the plugin. [See how to add another timestamp](docs/GUIDE.md#take-notes).

## Privacy and backups

OpenTube stores your queue in the vault. It doesn’t collect analytics or download videos for offline viewing.

| When you… | What connects and why |
| --- | --- |
| Add or refresh a channel | YouTube resolves the channel and supplies recent uploads. Scheduled and startup checks are off by default. |
| Enable thumbnails | YouTube image servers such as `i.ytimg.com` supply artwork. Thumbnails are off by default. |
| Open a player | The embedded player loads `youtube-nocookie.com`. An external player receives the video link. Google may receive requests in either case. |
| Import older uploads with an API key | Google’s YouTube Data API receives the key and channel request. OpenTube doesn’t save the key. This step is optional. |
| Save to OpenMarks | The optional OpenMarks plugin may request site icons under its own settings. |

[Review network activity and local storage](docs/GUIDE.md#privacy-and-network-access).

Keep your library exports and recovery copies private. They can include subscriptions and viewing history. Back up your Markdown notes separately.

## Help and development

[Illustrated guide](docs/GUIDE.md) · [Testing checklist](docs/COMMUNITY_TESTING.md) · [Report a security concern](docs/SECURITY.md) · [Report a bug](https://github.com/ExploitedBlackDuck/obsidian-opentube/issues) · [Build and release checks](docs/RELEASE.md) · [MIT license](LICENSE)

The optional [OpenMarks plugin for Obsidian](https://github.com/ExploitedBlackDuck/OpenMarks) lets you save videos as bookmarks.
