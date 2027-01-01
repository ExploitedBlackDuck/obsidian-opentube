# OpenTube Clipper Beta 2 for issue #1056

This desktop build uses the same plugin ID as Beta 1. For a local upgrade, disable the beta, replace main.js, manifest.json and styles.css in the existing opentube-clipper-beta directory, then reload Obsidian and enable the beta. Keep any data.json in place.

Open a Markdown note with a YouTube video URL in its source or url property. Run **Play Web Clipper transcript or sections**. The command reads the note without changing it. Opening the player contacts YouTube.

Use [the synthetic example](tests/fixtures/clipper-sections.md) to check parsing and layout. Its placeholder ID won't play. For live playback in a test vault, use a copy with an embeddable video URL.

1. Confirm the player lists Introduction, Network architecture and Configuration in note order. Introduction should end at 0:52. The explicit 3:15 end should be preserved. Configuration should show only 3:30.
2. Select a section in the player. Playback should seek to its start. End times are labels and don't stop playback.
3. Expand Transcript and select 0:23. Check that the same player seeks and that the Overview example isn't listed.
4. Remove the transcript from the copy, reopen and check that section jumps still work. Restore the transcript and remove the timed headings to check transcript-only mode.
5. Compare the note before and after playback. No edits should have been made by the player.

The parser recognises Markdown headings ending in (m:ss) or (h:mm:ss), with optional end times separated by a hyphen, en dash or em dash. A missing end uses the next timed heading if its start is later. The final section can remain open. Transcript lines use **0:23** · Text under a Transcript heading or inside a quoted [!note]- Transcript callout. Expanded and plain note callouts work too.

The player has no automatic highlighting or scrolling in this build.
