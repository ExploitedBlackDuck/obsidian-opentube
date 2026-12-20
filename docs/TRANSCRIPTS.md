# Search YouTube transcripts in OpenTube for Obsidian

**2.4.0 desktop candidate** · Tested with simulated vaults. Try this build in a disposable vault with sync off. It includes the 2.3.0 preview’s playlist changes, which older releases might not understand.

## Install in a test vault

1. Create an empty vault in Obsidian, then close it.
2. Unzip the desktop download. Place the entire **opentube** folder in the test vault’s **.obsidian/plugins/** folder. On Mac, press Command + Shift + period in Finder to show hidden files.
3. Reopen the vault. In **Settings → Community plugins**, enable OpenTube. The desktop ZIP includes main.js, manifest.json and styles.css. It doesn't include any of your data.

## Search while watching

1. Open a video in the embedded player. Expand **Search transcript** below the notes. On wide windows the search panel moves beside the player.
2. If the video has no saved captions, choose **Import transcript**. The video link is filled in. Paste captions or choose a file, then choose **Save Markdown**.
3. Enter a phrase and press Enter. Clear the field and search again to browse all captions. The panel shows up to 50 passages per page from this video only.
4. Start the video, then choose **Jump to** beside a match. A phrase across two captions jumps to the first one. Untimed results can still be quoted. Jumping leaves your draft text and timestamp alone.
5. Choose **Quote**. Select words or keep the entire passage. **Choose note…** appends the quote to an existing Markdown note. **Save to video note** uses the same destination as player notes, including videos opened from a pasted link. The source link starts at the first selected caption when timed. **Back to player** keeps the search results.

## Save a transcript

In **Video details**, choose **Transcript**. You can also open the command palette and choose **OpenTube: Import transcript**. Paste a YouTube link or video ID and enter a title. You don't need to subscribe to the channel.

Copy text from YouTube’s **Show transcript** panel with timestamps visible, or choose a UTF-8 TXT, SRT or WebVTT file. Only import captions you have permission to keep. Choose **Save Markdown**. The plugin doesn't fetch captions or send your text to a transcription service.

Both common timestamp layouts work. For example, try these fictional captions.

    0:00
    Introduction
    1:23 Public
    1:25 records changed in March.
    1:29 The archived copy still has the original column.

Files can be up to 2 MB and 20,000 passages. Subtitle start times round down to the whole second. Text without times is searchable. Its links open the video from the beginning.

## Find and quote a passage

1. Choose **OpenTube: Search transcripts** or the dashboard’s file search button. If you started in a video, select **All videos** to widen the search.
2. Type **public records** and press Enter. The phrase can span adjacent captions. Search ignores capitalization and extra spaces. Use **Next** for additional pages of 50 results.
3. Click **1:23** to open YouTube at the start of the match. **Open Markdown** opens the local file instead.
4. Choose **Extract passage**. Add surrounding captions with **+ Earlier** or **+ Later**. Select just the words you want, or leave the passage unselected to keep it all. Selecting only “records changed in March” makes the source link start at **1:25**.
5. **Choose note…** appends the quote and source link to an existing Markdown note. **Save to video note** creates or updates the tracked video’s note. From the separate transcript library, an untracked video saves to **OpenTube/Excerpts/**. Repeating an identical excerpt in the same note is blocked.

## Storage and privacy

The transcript is a plain Markdown file in **OpenTube/Transcripts/** named after its video ID. Your vault’s sync, backup and sharing settings apply. Searching reads those files on demand. The player reuses the current results while you change pages. Submit the search again to pick up edits. The quote editor checks the selected passage against the file again. It doesn't create an external index or contact YouTube. Opening a timestamp sends the video ID and time to YouTube.

Edit the words directly in Obsidian. Keep the ID filename, title heading, source link and bullet layout intact. Optional note properties are supported. A changed link or broken structure can make a file unreadable to the plugin. An identical import reuses the file. To replace it, move the old file outside the transcript folder first. Deleting the transcript in Obsidian leaves your saved quotes intact.

## Verification

The Mac Lab test used synthetic German captions. One match spanned two lines. The embedded player reached 1:22 and 0:12 from the results and kept the unfinished note. Compiled desktop and mobile tests cover quote destinations and duplicate protection. Physical mobile testing remains open.
