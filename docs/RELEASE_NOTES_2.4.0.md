# OpenTube 2.4.0 for Obsidian desktop

This version brings together the internal 2.3.x previews since the public 2.0.1 release.

## Take a note while you watch

Choose **Paste video link** and **Play in Obsidian**. Choose **Capture time**, write a thought and save it. Follow the timestamp in your Markdown note to revisit that moment. You can start with a single video. External players still use manual timestamps.

![The player’s note box with Capture time and Save note](screenshots/player-240.jpg)

[Explore the full feature list](../README.md#explore-opentube-241) or [follow the illustrated guide](GUIDE.md).

## What's new in 2.4.0

| Task | 2.0.1 | 2.4.0 |
| --- | --- | --- |
| Start taking notes | Choose a video from a channel. | Paste a single video link without subscribing. |
| Mark a moment | Enter a timestamp in Video details. | Capture the player time with a button or shortcut. Manual entry still works. |
| Find a quote | Look through your own notes. | Search imported captions, jump to timed matches and save excerpts with links. |
| Follow a series | Follow the channel. | Follow just the public playlist. |
| Show thumbnails | Enable remote images in settings. | You can also enable them on the dashboard or during setup. |
| Import Takeout | HTTP channel links could cause every row to fail. | Preview matching HTTP or HTTPS links and see why a row was rejected. |

## Other changes

- Revisit saved moments, change the capture shortcut or opt into [draft recovery](PREVIEW.md#recover-a-draft-after-restart).
- Press Escape in dashboard search to clear the query and keep focus in OpenTube.
- Return to an already open video note without opening another copy.
- Check a bookmark's location before clearing its saved status or deleting the file. [See how the two actions differ](GUIDE.md#save-a-bookmark-with-openmarks).

[Try transcript search](TRANSCRIPTS.md) · [Review known limitations](GUIDE.md#known-limitations)

## Before updating

[Back up your vault](GUIDE.md#update-or-remove-opentube), including its configuration folder. Export your OpenTube library as JSON and keep your Markdown files separately. Older versions don't understand playlist subscriptions.

The German interface is a preview. PocketTube group import is experimental and runs once per import. [Read the test results](TEST_REPORT.md) for platform coverage and remaining limitations.

[Compare backups](GUIDE.md#choose-a-backup) · [Roll back an update](GUIDE.md#roll-back-an-update)

## Community acknowledgments

Thank you to everyone in r/ObsidianMD who tested OpenTube, shared a workflow, reported a bug or asked how to get started. You asked for an easier way to capture ideas while watching. That's why you can now save a timestamp without leaving the player. Your reports also helped us fix duplicate note tabs and recognize HTTP channel links in Google Takeout exports.

Your feedback inspired [four examples you can try](GUIDE.md#four-ways-to-use-timestamped-notes).
