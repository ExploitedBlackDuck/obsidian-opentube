# Search YouTube transcripts in OpenTube for Obsidian

You can search imported captions in OpenTube 2.4.1 on desktop. If you already have OpenTube installed, skip to the [worked example](#find-a-word-across-videos).

## Optional desktop downloads in development

The public 2.5.0-beta.2 still uses manual import. 2.5.0-beta.3 supports optional caption retrieval with a local copy of yt-dlp. OpenTube doesn't install it. Use only captions you have permission to save. A download sends the video ID to YouTube. Saved transcripts are ordinary vault files and may sync to your other devices.

1. Open OpenTube settings on desktop. Enter the full path to your own yt-dlp executable. Choose English or German. Enable **Allow local yt-dlp caption downloads on this device**. These choices stay on this device.
2. Open a video's details and choose **Download transcript**. You can also enter the URL in **Import transcript** and choose the language there. OpenTube looks for creator captions first and then tries automatic captions.
3. If you want downloads on playback, enable **Automatically download missing transcripts when I open a video**. Browsing and refreshing feeds won't trigger downloads. Turn off permission to disable future downloads.

OpenTube keeps one transcript per video. If you request two languages at once, the first download continues. To change languages after it finishes, move the existing transcript outside the transcript folder first. A failed download won't save partial captions. If YouTube rate-limits the request, wait before trying again or use manual import.

Review the saved text before quoting it. Automatic captions can contain errors. Automatic retrieval when opening videos is a separate choice and starts off. Existing transcripts should remain untouched. If captions are unavailable, use the paste or file steps below.

## Install in a test vault

Create an empty desktop vault. Go to **Settings → Community plugins → Browse**. Search for **OpenTube**, install it and select **Enable**. For a manual installation, follow the [installation guide](../README.md#install-opentube).

## Find a word across videos

OpenTube searches captions you've saved in your vault. Search works offline. Use text you have permission to keep. The following example uses fictional captions in a test vault.

From the dashboard, choose **…** beside **Refresh All**, then **Search transcripts → Import transcript**. Enter your own video link. Paste timestamped text like this or choose a subtitle file.

    0:00 How can we see air moving?
    0:24 Warm air bends light differently than cool air.
    1:23 Watch the airflow above the candle.
    2:08 A small fan changes the direction of the plume.

![Import transcript shows four timestamped lines and the Save Markdown button](screenshots/import-240.jpg)

Choose **Save Markdown**. Return to **Search transcripts**, type `airflow` and press Enter. The example finds one match at **1:23**.

![The airflow search finds the sentence about the candle at 1:23](screenshots/match-240.jpg)

Choose **1:23** to open the source on YouTube. Choose **Open Markdown** to read the transcript locally. To keep the sentence in a research note, select **Extract passage → Choose note…** and pick the note.

## Search while watching

1. Open a video in the embedded player. Expand **Search transcript** below the notes. On wide windows the search panel moves beside the player.
2. If the video has no saved captions, choose **Import transcript**. The video link is filled in. Paste captions or choose a file, then choose **Save Markdown**.
3. Enter a phrase and press Enter. Clear the field and search again to browse all captions. The panel shows up to 50 passages per page from this video only.
4. Start the video, then choose **Jump to** beside a match. A phrase across two captions jumps to the first one. Untimed results can still be quoted. Jumping leaves your draft text and timestamp alone.
5. Choose **Quote**. Select words or keep the entire passage. **Choose note…** appends the quote to an existing Markdown note. **Save to video note** uses the same destination as player notes, including videos opened from a pasted link. The source link starts at the first selected caption when timed. **Back to player** keeps the search results.

## Save a transcript

In **Video details**, choose **Transcript**. You can also open the command palette and choose **OpenTube: Import transcript**. Paste a YouTube link or video ID and enter a title. You don't need to subscribe to the channel.

Copy text from YouTube’s **Show transcript** panel with timestamps visible, or choose a UTF-8 TXT, SRT or WebVTT file. Only import captions you have permission to keep. Choose **Save Markdown**. Manual import works without a helper or transcription service.

Both common timestamp layouts work. For example, try these fictional captions.

    0:00
    Introduction
    1:23 Public
    1:25 records changed in March.
    1:29 The archived copy still has the original column.

Files can be up to 2 MB and 20,000 passages. Subtitle start times round down to the whole second. Text without times is searchable. Its links open the video from the beginning.

## Find and quote a passage

1. Choose **OpenTube: Search transcripts** or **… → Search transcripts** beside **Refresh All**. If you started in a video, select **All videos** to widen the search.
2. Type **public records** and press Enter. The phrase can span adjacent captions. Search ignores capitalization and extra spaces. Use **Next** for additional pages of 50 results.
3. Click **1:23** to open YouTube at the start of the match. **Open Markdown** opens the local file instead.
4. Choose **Extract passage**. Add surrounding captions with **+ Earlier** or **+ Later**. Select just the words you want, or leave the passage unselected to keep it all. Selecting only “records changed in March” makes the source link start at **1:25**.
5. In beta.3, check the source title. You can supply your own citation key such as `smith2026`. Choose `[@smith2026]` for Pandoc or `@smith2026` for a bare key. OpenTube links the passage to YouTube. You supply any corresponding bibliography entry.
6. **Choose note…** appends the quote and source link to an existing Markdown note. **Save to video note** creates or updates the tracked video’s note. From the separate transcript library, an untracked video saves to **OpenTube/Excerpts/**. Repeating an identical excerpt in the same note is blocked.

## Storage and privacy

The transcript is a plain Markdown file in **OpenTube/Transcripts/** named after its video ID. Your vault’s sync, backup and sharing settings apply. Searching reads those files on demand. The player reuses the current results while you change pages. Submit the search again to pick up edits. The quote editor checks the selected passage against the file again. It doesn't create an external index or contact YouTube. Opening a timestamp sends the video ID and time to YouTube.

Edit the words directly in Obsidian. Keep the ID filename, title heading, source link and bullet layout intact. Optional note properties are supported. A changed link or broken structure can make a file unreadable to the plugin. An identical import reuses the file. To replace it, move the old file outside the transcript folder first. Deleting the transcript in Obsidian leaves your saved quotes intact.

[Return to the guide](GUIDE.md#take-notes) · [Back up your transcripts](GUIDE.md#choose-a-backup)
