# OpenTube 2.4.0 desktop release candidate

Feature development is frozen for this local candidate. The published desktop release is 2.0.1. Don't install the preview over a production vault. Previous releases won't understand playlist subscriptions. Use a disposable vault with sync off.

## PocketTube import (experimental)

Try this in a disposable vault. The importer has been tested with synthetic backups. Compatibility with a current PocketTube export still needs confirmation.

1. In the PocketTube subscription extension, open **Backup** and export a JSON file. Keep it private.
2. In OpenTube, open **Import / Export** and expand **Import PocketTube groups (experimental)**. Choose the file there. The regular JSON box is for OpenTube backups.
3. Check each collection path and its new channel count. OpenTube keeps existing subscriptions where they are. Each new channel goes into the first group that lists it in the file. Additional memberships are counted and skipped. Empty groups are included.
4. Choose **Import PocketTube groups** to confirm. Closing the dialog before confirmation cancels the preview. A successful import adds local records. It doesn't sync future changes with PocketTube.
5. Refresh to replace channel IDs with titles and load videos. Manual and scheduled refreshes contact YouTube. Turn off automatic refresh before importing if you want to stay offline.

The preview accepts up to 8 MB, 500 groups, 32 levels and 50,000 channel references. It reads group names, nesting and YouTube channel IDs. It skips invalid references and ignores extension preferences. It rejects circular or ambiguous group structures. The import doesn't require a Google account or API key.

## German preview

OpenTube follows Obsidian's interface language when the host provides it. German regional variants use the same translation. Other languages and older hosts use English. Subscription settings, collections, older video imports, dashboard filters, playback settings, video details, transcript controls and validation messages are available in German. Some secondary dialogs and service errors still appear in English. Language selection doesn't translate caption text or change saved note formats.

### Editing a subscription

Paste a new URL in the channel or playlist settings and choose **Save & Refresh**. A different subscription opens separately. If you already follow it, OpenTube keeps its Shorts preference. To change that preference, edit the destination channel directly.

### Schnellstart auf Deutsch

Unter **Einstellungen → OpenTube → Standardwiedergabe** kannst du **Jedes Mal fragen** wählen. So entscheidest du bei jedem Video, wo es abgespielt wird.

1. Wähle **Videolink einfügen** und gib einen YouTube-Link ein. Mit **Notiz erstellen oder öffnen** kannst du ohne Wiedergabe schreiben.
2. Wähle **In Obsidian abspielen** und starte das Video. Dabei wird eine Verbindung zu YouTube hergestellt.
3. Wähle **Zeit erfassen**, schreibe einen Gedanken auf und wähle **Notiz speichern**. Unter **Gespeicherte Stellen** kannst du zu dieser Stelle zurückspringen.
4. Öffne **Transkript durchsuchen**. Falls noch kein Transkript vorliegt, wähle **Transkript importieren**. Füge Untertitel mit Zeitstempeln ein oder wähle eine Datei. Verwende nur Untertitel, die du speichern darfst. Wähle **Als Markdown speichern**.
5. Gib einen Suchbegriff ein und drücke die Eingabetaste. Wähle **Springe zu** neben einem Treffer oder **Zitieren**. Markiere die gewünschten Wörter und wähle **In Videonotiz speichern**. Ohne Markierung wird die gesamte Textstelle zitiert.

### Abos bearbeiten

Füge die neue URL in den Kanal- oder Playlist-Einstellungen ein. Wähle **Speichern und aktualisieren**. Ein anderes Abo wird separat geöffnet. Wenn du diesem Kanal bereits folgst, bleibt seine Einstellung für Shorts erhalten.

Unter **Ältere Videos** kannst du einen weiteren Feed prüfen oder eine CSV-Datei als Text einfügen. Nur der optionale Google-API-Import benötigt einen Schlüssel.

### Fehler beim Transkriptimport

Falls beim Import „Der Zeitraum des Untertitels ist ungültig“ erscheint, prüfe die Zeitangaben. Die Endzeit muss nach der Startzeit liegen. Du kannst den eingefügten Text direkt korrigieren.

Entwürfe bleiben standardmäßig nur bis zum Schließen des Vaults oder Neuladen des Plugins erhalten. Speichere wichtige Notizen vorher.

## Start with a single video

1. Choose **Paste video link**. Paste a YouTube link or video ID. You can add a title for a new standalone note.
2. Choose **Create or open note** to skip playback. Or choose **Play in Obsidian** to load YouTube and take notes as you watch.
3. Click in the note box. Press **Cmd + Shift + Enter** on Mac or **Ctrl + Shift + Enter** on Windows or Linux to capture the time. Type a thought and press **Cmd/Ctrl + Enter** to save.

You don't need to subscribe. Standalone videos won't appear in your feed. Paste the same link again to play it or reopen its note. Short and full links share a video ID. Keep the file named `YouTube - VIDEO_ID.md` in your configured notes folder so OpenTube can find it. If the note's already open, OpenTube focuses its tab. By default, save drafts before restarting Obsidian.

### Choose a capture shortcut

Go to **Settings → OpenTube → Capture time shortcut**. Choose Cmd/Ctrl + Shift + Enter (default), Cmd/Ctrl + Shift + Y or **Button only**. Reopen the embedded player after changing the setting. Click in the note box so the player iframe won't intercept your keys. Cmd/Ctrl + Enter saves in every mode. You can keep typing in the note box after saving.

If you keep the dashboard and a note side by side, **Open / Sync Obsidian note** reuses the note in the other pane when the same file also has a tab behind the dashboard. OpenTube leaves existing duplicate tabs alone.

## Start with a subscription

1. Open the OpenTube dashboard. Choose **+ Channel or playlist** and paste a public playlist URL such as [Neural networks](https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi). Choose **Add & Refresh**.
2. Choose **… → Video details** on a video card. Enter a time like 1:23 under **Video notes** and type a thought. Choose **Create Note**.
3. In the Markdown note, follow the timestamp to reopen that moment on YouTube. You can still read the note after disabling the plugin.

A playlist follows its public feed. This captures the entries the feed returns on each check. It won't backfill a whole series or mirror removals. The same video can appear under several subscriptions with one watch status. Channel history and Shorts filtering apply to channels only. Use OPML for subscriptions or JSON for the library. Back up the actual Markdown files separately.

## Take notes while watching

Choose **Play with… → In Obsidian**. Start playback and choose **Capture time** when you hear a point worth saving. The captured time stays fixed while you type. Choose **Save note** or use Cmd/Ctrl + Enter in the comment box. Saving leaves the player open. If you close the player, open the same video's details to continue typing. Both editors share one draft per video. A successful save clears the draft unless you edited it during the save. Clear both fields to discard a draft.

### Find a phrase while watching

Expand **Search transcript** in the player. Import captions if prompted, then search this video. Choose **Jump to** to listen again or **Quote** to save a passage with its source. Your draft stays separate. See [Search while watching](TRANSCRIPTS.md#search-while-watching).

### Jump to a saved moment

Start playback in Obsidian. Expand **Saved moments** below the note box. Choose a timestamp to jump within the same video. Your unfinished comment and its timestamp stay in place. To save a thought at the new position, choose **Capture time** after the player settles.

OpenTube reads the matching Markdown note when you expand the panel. It lists OpenTube timestamp bullets in playback order, 40 at a time. Saving a new timestamp refreshes the open list. If you edit the file elsewhere, collapse and reopen the panel. The panel skips code fences and unrelated links. It reads notes up to 2 MiB. The original Markdown links still work outside the plugin.

### Recover a draft after restart

By default, unfinished notes stay in memory until you close the vault or reload OpenTube. On Obsidian 1.8.7 or newer, go to **Settings → OpenTube → Advanced settings → Recover drafts after restart** and choose **Turn on draft recovery**. This includes any drafts already in memory.

OpenTube stores video IDs, text, timestamps and save status in plain text on this device for this vault. They're separate from synced vault files and library exports. Anyone with access to the device's app storage could read them. This isn't a backup. It doesn't cover transcript imports.

Reopen the same video to continue. For a standalone video, paste its link again and open the player. Save to Markdown or clear both fields to remove the local draft. **Turn off draft recovery** removes all stored copies and keeps the current session's drafts in memory.

If a save was interrupted, check your Markdown note. Clear both fields if the entry's already there. Otherwise, unlock the draft and save. If storage fails, copy the text and timestamp to a safe note before restarting.

### Playback limits

If the player reports a different video, automatic time capture stops until it reports the original video again.

The privacy-enhanced iframe can send requests to Google. The preview listens for time messages from that frame only. This is an experimental interface. If no recent time arrives, enter it manually. External players don't expose their clock here. No Google account or key is necessary for these steps.

## Find a passage again

1. Choose **Video details → Transcript** or run **OpenTube: Import transcript**. Paste text or load a TXT, SRT or VTT file. Choose **Save Markdown**.
2. Run **OpenTube: Search transcripts**. Enter a phrase and press Enter. Select a time to open YouTube or **Extract passage** to choose the words and destination note.
3. See the [transcript guide](TRANSCRIPTS.md) for file limits, storage, editing and privacy.

For a research reference, enter an existing key such as smith2026. Choose **Insert [@key]** for Pandoc or **Insert @key** for a bare key. Add your time separately and save the note. These follow [ZotFlow citation formats](https://zotflow.peterduan.dev/citation-guide). No library lookup, verification or Zotero record creation is performed.

## Test builds

Build with npm ci, npm run build and npm run build:mobile. The desktop build retains the optional Mac DuckDuckGo launcher. The separate mobile preview excludes the Node launcher and uses the browser or an explicit playback choice. The mobile build fails if it detects unexpected runtime imports.

Use only one build per disposable vault. With the vault closed, extract the opentube folder under .obsidian/plugins, then reopen and enable it. For mobile testing use the mobile archive only. Switch back by removing the disposable vault from your test workflow. No changes to the public release are needed.

## Before release

- Verify successful installation and keyboard navigation in a new Mac vault. Check focus after closing a modal and confirm drafts survive a failed save.
- Compare captured times with actual playback before and after a seek, pause and reload. Test unavailable embeds. Check existing notes after restart.
- Check multi-author public playlists, repeated refresh and mixed subscriptions against YouTube. Test offline behavior and removal with existing watch flags.
- Test a real citation key with ZotFlow. Check timed and untimed transcripts using non-English text. Test contrast, large fonts and narrow layouts.
- Repeat on Windows and Linux. Test iPadOS and Android on hardware including the soft keyboard, external handoff and foreground resume. Use synthetic data for sync checks.
- Report the build, device, expected behavior and actual result. Don't send personal notes, transcripts, credentials or private links.
