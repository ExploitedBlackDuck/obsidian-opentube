# OpenTube for Obsidian

Follow YouTube channels, keep a watch list and turn a moment in a video into a Markdown note. Your queue stays in your vault. You don't need a Google account or API key.

![OpenTube’s Unwatched Queue in Obsidian with YouTube thumbnails from Dave’s Garage, Paolo fromTOKYO and 3Blue1Brown](docs/screenshots/thumbnails.jpg)

*To see video artwork like this, turn on **Load remote thumbnails** in **Settings → OpenTube**. It’s [off by default for privacy](docs/GUIDE.md#show-youtube-thumbnails).*

**2.0.0 is a release candidate.** It hasn't been submitted to Obsidian Community Plugins yet. This repository contains the Obsidian plugin. The standalone Rust app is a separate project.

[Install the test build](#install-the-test-build) · [Illustrated guide](docs/GUIDE.md) · [Share feedback](docs/COMMUNITY_TESTING.md)

## Install the test build

Use a new vault without private notes or sync. Only enable code you trust.

1. Download the [2.0.0 test kit](https://github.com/ExploitedBlackDuck/obsidian-opentube/raw/refs/heads/main/release/opentube-test-kit-2.0.0.zip) and unzip it.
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

- Click a title to open the default browser. Choose **Play with…** to try **In Obsidian** or DuckDuckGo for Mac. If a video won't play inside Obsidian, use your browser.
- For **YouTube Premium**, sign in to YouTube in your default browser. OpenTube doesn't accept passwords, import cookies or block ads. Embedded playback and Duck Player don't guarantee ad-free viewing or anonymity.
- Open **Video details**, enter a timestamp like `1:23` and write a comment. Choose **Create Note** or **Append / Open Note**. The link takes you back to that moment.
- Press **L** to save a selection for later or **W** to toggle watched status. Your status doesn't sync with YouTube.

![Video details with a timestamp and a note about research](docs/screenshots/timestamp.jpg)

## Privacy and backups

Adding and checking channels sends requests to YouTube. Optional thumbnails, playback and history imports can also contact Google. OpenTube doesn't collect analytics or download video files. [See what connects and when](docs/GUIDE.md#privacy-and-network-access).

Keep your library exports and recovery copies private. They can include subscriptions and viewing history. Back up your Markdown notes separately.

## Help and development

[Illustrated guide](docs/GUIDE.md) · [Testing checklist](docs/COMMUNITY_TESTING.md) · [Report a problem](https://github.com/ExploitedBlackDuck/obsidian-opentube/issues) · [Build and release checks](docs/RELEASE.md) · [Changes](CHANGELOG.md) · [MIT license](LICENSE)

The optional [OpenMarks plugin for Obsidian](https://github.com/ExploitedBlackDuck/OpenMarks) lets you save videos as bookmarks.
