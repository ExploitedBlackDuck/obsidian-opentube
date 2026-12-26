# OpenTube for Obsidian | 2027 roadmap

Updated December 23, 2026 · Baseline 2.4.1 · OffByDefault Security Labs

**Capture a thought while the video is playing and find that moment again later.** Keep the result readable in an existing vault without OpenTube. This plan covers the Obsidian plugin only. The Rust application has its own release cycle.

## First priority after 2.4.1 · iPad beta

The iPad beta has its own plugin ID. Keep it separate from the 2.4.1 desktop release. Aim for a small volunteer beta in early January 2027. This depends on access to a physical iPad and successful device testing.

**Goal.** A student can paste a public video link, watch in Obsidian, capture a thought with a timestamp, close the vault and return to that moment from one Markdown note.

**December 22 update.** The private 2.5.0-beta.11 kit uses the separate plugin ID `opentube-ipad-beta`. Mac checks passed in native Obsidian and Safari. Installation, playback, touch editing and recovery still need verification on a physical iPad. Keep the beta in a disposable vault with sync off.

### Before inviting testers

1. **Isolate the beta.** Give the beta a distinct version and release channel. Check the manifest, tag and installed files together. Keep the stable release and update path intact. Test a pinned prerelease through [BRAT](https://docs.obsidian.md/plugins/releasing/beta-testing) in a fresh local vault with sync off. Never install both builds in one vault. Verify removal and return to the stable desktop build in a separate vault.
2. **Test the player on an iPad.** Start a public video with a tap. Pause, seek forward and back, then capture and reopen three moments. Compare each link with the displayed time within one second. Never reuse the previous time after seeking. Test a blocked embed and a manual timestamp after returning from the browser. If automatic capture fails, keep the full beta on hold and label any manual-only test separately.
3. **Test the editor by touch.** Check portrait, landscape and a narrow multitasking window. Keep Capture time and Save note reachable above the onscreen keyboard. Repeat with a hardware keyboard if available. Try transcript search, quoting, jumping back and VoiceOver labels.
4. **Protect the note.** Switch apps mid-draft, return, save and reopen the vault. Test recovery on and off, a failed save and a retry. Confirm one intact Markdown entry and a working time link. Test JSON export and restore separately from Markdown backup. Stop for a crash, lost text, duplicate entry or incorrect timestamp.
5. **Run a small pilot.** Invite three to five volunteers across two iPad sizes after an internal device pass. Provide a short installation and removal guide, a public sample link and a feedback form. Collect only build numbers, iPad model, iPadOS and Obsidian versions, orientation, keyboard type, expected and actual results. Ask for a second check the next day. Omit private notes, histories and backups.

Leave Android validation, account sync, collection changes and desktop download tools outside the initial iPad beta. Expand device support only after testing each platform.

## Study and lecture feedback · December 22

Two Reddit readers mentioned study videos and lectures. An 11-inch iPad Pro owner offered to test. These comments suggest a workflow to test. We haven't established demand for a separate study mode.

- **First iPad session.** Use a public sample and synthetic notes. Seek to three moments and compare captured times within one second. Rotate the screen, switch apps and return to the draft. Tap Save twice and check for one entry. Reopen the vault and follow the link back to the right moment. Stop on a crash, lost text, a duplicate or a wrong timestamp.
- **Follow-up.** Ask whether the tester could find the explanation the next day and what slowed them down. Ask about PocketTube separately. Keep personal exports and lecture recordings out of the first test.
- **Available in 2.4.1.** Readers can [search imported transcripts across videos](TRANSCRIPTS.md#find-a-word-across-videos), [import YouTube subscriptions from Google Takeout](GUIDE.md#bring-your-youtube-subscriptions-into-opentube) and try the experimental one-time PocketTube import. Automatic caption downloads remain a desktop experiment.

## Where we are

The first 15 hours brought 391 reported Reddit upvotes. That measures interest. The more useful evidence for planning came from readers who described where they got stuck, including installation, finding the timestamp control and opening duplicate tabs.

The [2.4.1 desktop plugin](PREVIEW.md) has embedded timestamp capture, larger editors, drafts that last for the vault session, public playlist feeds, searchable imported transcripts and manual citation keys. In the Mac test, immediate captures after forward, backward and repeated seeks matched the displayed time. A late player update can still affect capture. See the [test record](#historical-test-results) below.

**Can a first-time user paste one video link, save a thought and return to the right moment the next day without subscribing?** Prioritize that path before adding more settings.

### December 19 Mac checkpoint

In OpenTube Lab on Obsidian 1.15.1, short and full links opened one standalone note. The library stayed at 170 videos. Opening the same subscribed video note twice reused its tab and preserved the existing 1:22 entry. Cmd + Shift + Enter captured 0:16 with the player paused at 0:16.

The Mac Lab now offers two shortcut presets and button-only capture. Cmd + Shift + Y matched the paused player at 0:12. Cmd + Enter appended a single linked entry, retained the earlier 1:22 entry and kept keyboard focus in the player editor. After fixing stale settings, the panel retained button-only mode and then the restored default when reopened.

With the same note open twice, Open / Sync selected the right pane and kept the dashboard visible on the left. No third tab opened. On the same Mac, Open / Sync brought a detached note forward, preserved the selection on line 36 and kept the same scroll position. The note checksum stayed unchanged.

Opt-in draft recovery is in the Lab preview. On Mac, reloading Obsidian restored an unsaved comment and its 0:37 timestamp. The first toggle showed inconsistent state. After switching to explicit on and off actions, the settings and editor agreed after reload. The discarded test draft stayed empty. Recovery is off by default. Physical mobile testing remains open.

## Proposed 2027 milestones

Odd minor versions are development builds. Even minor versions are stable releases. The public desktop 2.5.0-beta.2 covers course import. The four enhancements below are available for testing in 2.5.0-beta.3 for 2.6.0. Test fresh installs and upgrades from 2.4.1 on macOS, Windows and Linux before promoting the desktop build. Keep the iPad test kit separate.

These windows guide development. They aren't release commitments. The version numbers refer to the Obsidian plugin. Keep the Rust app on its own schedule.

| Window | Milestone | Result a tester should see |
| --- | --- | --- |
| First after 2.4.1 | iPad beta · highest priority | Install in an isolated vault, capture by touch and reopen the saved moment on a real iPad |
| January target | 2.6.0 desktop · Full public playlist import | Import older lessons in playlist order and resume a course without losing notes or watched status |
| Q1 | Desktop follow-up · Take notes on one video | Start from a link, save a timestamp, reopen the same note and recover an unfinished draft |
| January target | 2.6.0 · Organize, review and cite | Filter videos, put a channel in several collections, download timed captions with optional yt-dlp and quote a passage |
| Q2 | Lecture review experiment | Find a passage in one course and return to the saved explanation the next day |
| Q2–Q4 | German localization | Use the core workflow in German, with English fallback and unchanged vault files |
| Q3 | PocketTube import and optional sync | Import a backup once or opt in to ongoing updates from PocketTube to OpenTube |
| Q3 | Keep a local copy | Attach an existing video and play it offline at the right timestamp |
| Q4 | Work across devices | Repeat the workflow on tested tablets and desktops, including a vault missing its local media |

### January · Import a public playlist as a course

A reader wants to study older courses that extend beyond the roughly 15 videos in a public feed. Keep **Follow playlist** for recent updates. Add **Import full playlist** for a one-time import from a public playlist URL.

- Preview the lesson list in playlist order before saving. Include all available pages without requiring sign-in or a Google API key. Flag unavailable lessons and clearly label incomplete results.
- Show watched progress and let the reader resume at the first unwatched lesson. Keep intentional repeats in order while sharing the same video's notes and watched status across playlists.
- Reimport without duplicating entries. Preserve notes and progress when lessons move or disappear. Cancellation or a failed fetch must leave the existing library intact.
- Before release, test 15, 16 and 101 entries, including repeated videos, unavailable lessons and an interrupted import. Verify a real public course against its original order in a disposable Obsidian vault. Reopen the vault, confirm progress and notes, and investigate any crash before shipping.

**December 23 development checkpoint.** The [direct importer](COURSES.md) saved 35 MIT lectures and 158 Python lessons in order in Obsidian 1.16.2. Both courses survived a reload. Reimporting the MIT course preserved watched progress. Beta.2 targets playlist validation, backup merging and course editing. The optional Google API route has only been tested with simulated responses.

### Q1 · Take notes on one video

1. **Fix duplicate tabs first.** The preview now reuses an open Markdown tab. Focus an existing note by vault path, keep the cursor and scroll position, and test split panes and pop-out windows. Saving from the player must keep focus there. Opening a note twice must never append the same entry twice.
2. **Start with a link.** Put **Paste video link** beside **Add channel or playlist**. Open a public video without subscribing, importing captions, signing in or supplying an API key. Reuse the note for alternate URLs pointing to the same video ID.
3. **Make capture easy to find.** Show **Capture time** beside the note editor. Add a configurable capture shortcut distinct from the existing save shortcut. Preserve manual entry for external players. Test pausing, rapid seeking, blocked embeds and failed writes.
4. **Protect unfinished work.** Offer opt-in restart recovery with a clear storage and sync explanation. Keep session-only mode available. Test restart, interrupted writes, conflicting drafts, discard and successful save. Never silently overwrite a newer draft or restore a saved entry as unsaved.

For release, give five new testers a public link and no walkthrough. Aim for four to save and reopen a timestamped note without help. Record where each person hesitated. Any reproducible lost or duplicated entry blocks release.

### Q2 · Review and cite

- **In the Lab preview.** Saved moments reads timestamp links from the matching Markdown note. On Mac, the paused player jumped forward to 1:22 and back to 0:12 while preserving an unsaved comment. Test longer notes and touch navigation on physical devices before release.
- **In the Lab preview.** Search local captions beside playback and quote selected words with a link to the first selected caption. A Mac test found both matches for “FÜR ÄLTERE” in synthetic German captions, including a match across two lines. Both jumps preserved the draft. Compiled checks cover untimed passages and duplicate quotes. Long transcript performance and physical device tests remain open.
- Validate an existing citation key in a real ZotFlow paper-writing workflow. Keep direct library integration exploratory until users identify a step that manual keys cannot cover.
- Prototype pause while writing and note templates only if testing exposes a need. Keep the default workflow short.
- Evaluate an optional recipe template for cooking videos. Include ingredients and quantities, timestamped steps, and space for substitutions and personal adjustments. Test whether someone can jump straight to a technique, then reopen the same Markdown note after cooking to record what worked.

Before release, confirm a tester can find a quotation, cite it once and return to its source. Disable OpenTube and confirm the quotation, citation and link remain readable.

#### Q2 · Test lecture review

1. **Try a lightweight lecture template.** Compare the existing editor with optional Markdown prompts for a key idea, a timestamped example and an open question. Keep the default editor unchanged. Check that the note remains readable with OpenTube disabled.
2. **Test course filters.** Put the same phrase in two courses using synthetic transcripts. Search one collection and confirm only its matches appear. Clear the filter to recover both courses. Open a timed match and verify that the draft survives. Keep untimed results readable without inventing timestamps.
3. **Decide after testing.** Ask which approach made it easier to find the explanation the next day. Only pursue a separate study mode if the existing controls and optional template leave a specific gap.

#### 2.6.0 · Select videos and organize channels

- **Selective video filtering.** A [digital art learner](https://www.reddit.com/r/ObsidianMD/comments/1yo9vhi/comment/19ue19h9g08e8/) wants tutorials without product reviews. Offer per-channel include and exclude terms, a preview, and individual keep or hide controls. Evaluate an optional 30-video display limit. Keep filters reversible, preserve notes, saved items and history, and test that hidden videos stay hidden after refresh.
- **Multiple collections per channel.** A [reader organizing channels by topic](https://www.reddit.com/r/ObsidianMD/comments/1yo9vhi/comment/19ue019xnyykl/) described grouping channels by their own interests. Allow one channel in several collections, including nested ones. Migrate existing assignments, deduplicate refreshes and parent counts, and keep a single viewing history. Removing membership must leave the channel and other memberships intact. Test backup, restore and repeated PocketTube imports.
- **December 20 follow-up.** The reader confirmed that multiple memberships would help. Test a channel in both Tech and Python. One refresh should produce one video and one note across both views. Ask whether they also want to file just one woodworking tutorial without adding the whole channel. Treat per-video filing as a separate question.

#### 2.6.0 · Automatic transcript downloads on desktop

OpenTube 2.4.1 keeps manual import. For 2.6.0, add **Download transcript** for the current video. Offer **Automatically download missing transcripts when I open a video** as a separate choice, off by default. Explain that this contacts YouTube and that vault sync can copy saved captions. Never fetch captions during startup, feed refresh or library browsing.

- Use a separately installed [yt-dlp](https://github.com/yt-dlp/yt-dlp). Reuse the extractor’s caption-only workflow without its plain-text cleanup. Prefer creator captions in the selected language, then try automatic captions. Keep WebVTT timestamps for search, jumps and quotes. Don't download audio or video.
- Check for an existing transcript by video ID before requesting captions and again before saving. Share concurrent requests. Pass validated, size-limited UTF-8 captions through the existing Markdown importer. Never overwrite edits. Clean up temporary files on cancellation and failure.
- Require permission to save captions. Review platform terms and Obsidian plugin guidelines before shipping. Use a locally selected executable, fixed arguments, a validated video ID and a timeout. Disable external configs, extra plugins and playlists. Never invoke a shell, install software automatically, request cookies or require a Google API key.
- Test on Mac, Windows and Linux with authorized English and German examples. Verify one request per video opening, offline reuse, correct quote links and no requests with the option off. Check missing tools, unavailable captions, rate limits and malformed files. Keep paste and file import available with a clear explanation when retrieval fails.

### German localization for the Obsidian plugin

**December 19 preview.** English and German catalogs now cover the first-use prompts, direct video links, player, capture, draft recovery controls, saved moments, transcript search and quotations. The preview includes a [German quick start](PREVIEW.md#schnellstart-auf-deutsch). Dashboard filters, refresh notices and settings now use the same catalogs. Compiled checks compare filter and playback option values in German and English. Video details and 21 transcript and citation errors are translated. The German tests open a video card, verify its watch status, reject a reversed subtitle interval without clearing the input and prevent a duplicate quotation.

Channel, playlist, collection and older video dialogs now use German labels. Offline tests cover switching between subscriptions with different Shorts preferences and restoring the feed selection after a failed refresh. Library backup and import, privacy tools, other service errors, native-speaker review and physical device checks remain open.

Both compiled bundles passed a simulated German host test with 20,000 timed captions. The test paged in both directions without another file read, saved a quotation at 5:33:19, then verified the original files were unchanged. This fixture doesn't establish performance on a phone.

German will be the first additional interface language. The launch screenshot showed 7.8% of views from Germany. That gives us a reason to recruit German-speaking testers. It doesn't tell us which language those readers prefer.

- **Q2.** Move interface strings into an English catalog with stable keys. Start with onboarding, playback, notes and transcript search. Follow Obsidian's language setting, including regional German variants. Fall back to English for missing translations.
- **Q3.** Add German labels, keyboard hints, notices, errors, privacy explanations, settings and a quick-start guide. Ask native speakers to review wording and accessibility labels. Check singular and plural counts, long labels, umlauts and ß on narrow screens.
- **Q4.** Ask German-speaking testers to open a link, capture a note, find a caption and cite it without an English walkthrough. Fix clipped controls and confusing wording. Track missing keys in automated tests before adding another language.

Changing the interface language must leave Markdown, existing folder names, property keys, saved values, video IDs, timestamps, links and user-imported captions intact. Translating video content is outside this milestone.

### Q3 · Bring PocketTube collections into OpenTube

A [Reddit follow-up](https://www.reddit.com/r/ObsidianMD/comments/1yo9vhi/comment/19udf94c217k4/) confirmed a preference for ongoing updates. Keep the one-time local import available. Plan optional one-way synchronization from PocketTube to OpenTube after 2.4.1. The reader left sync direction and conflict handling open.

1. **Experimental preview in 2.3.2.** Read a subscription backup, show the group hierarchy and counts, and wait for confirmation. Keep existing subscriptions in place. Verify a recovery copy before merging. The [preview guide](PREVIEW.md#pockettube-import-experimental) explains how repeated memberships work.
2. **Before community release.** Verify a current browser export made with disposable groups. Compare group paths, empty groups, duplicate memberships and channel IDs before and after a second import. Check desktop and mobile file pickers. Ask testers for redacted examples only.
3. **Use the 2.6.0 membership model.** Preserve every group for a channel when available. Verify repeated imports and nested counts before enabling sync.

#### Ongoing one-way sync

- **Choose the source.** First verify whether PocketTube provides a supported way to read changes or an automatically updated local export. A static backup only supports manual reimport. Keep sync off by default and never write changes back to PocketTube.
- **Preview the first sync.** Let users choose groups and review changes before enabling automatic updates. Apply new channels and unambiguous moves or renames only to linked groups. Ask before replacing local edits or removing memberships. Leave OpenTube-only collections, notes, transcripts and viewing history intact.
- **Handle interruptions.** Show the last successful sync and let users pause or disconnect without losing data. If the source is missing, incomplete or unreadable, keep the last good library and explain how to retry.
- **Verify before release.** Test additions, renames, moves, multiple memberships, removals and conflicting edits with disposable groups. Repeat an unchanged sync and confirm it creates no duplicates. Disconnect and verify that later PocketTube changes have no effect.

The initial parser uses the named channel arrays and `ysc_settings.sub_groups` structure described in [WadsTube’s migration source](https://github.com/runty/wadstube/blob/main/server/lib/migrate.js). This is an observed format, not an official schema. Automated tests use synthetic data. Real export compatibility remains unverified.

### Q3 · Evaluate ongoing YouTube subscription updates

A reader wants new YouTube subscriptions to appear automatically. Takeout is a snapshot. Keep manual reimport available and evaluate a separate opt-in, read-only connection. Document permissions, revocation and local storage before implementation. Keep the core plugin usable without an account or API key.

Preview additions and ask before removing any channel. Verify that repeated updates, disconnects and partial responses preserve local collections, notes and watch history. Test independently of PocketTube sync and ordinary video refreshes.

### Q3 · Evaluate standalone local lectures

A reader asked about local files. Confirm the file type and whether they need a YouTube link before committing to support. Explore opening a user-owned lecture from the vault without a YouTube ID. Test offline capture, reopening a timestamp and relinking a moved recording without losing notes. Keep this separate from linking a backup to an existing YouTube video.

### Q3 · Preserve access when a video disappears

Start with an existing vault attachment chosen by the user. Offer copying an authorized file into the vault as a separate action with a size and sync warning. Keep the original URL and video ID. Exclude automatic YouTube downloads, stream recording and credential collection.

| Situation | Expected behavior |
| --- | --- |
| Video drops out of a feed | Retain the library record. Feed absence alone doesn't establish deletion. |
| YouTube is unavailable | Offer **Play local copy**. In offline mode, avoid loading the YouTube frame or thumbnail. |
| Copy has been edited | Let the user check timing before reusing timestamps. Warn when a saved moment exceeds the local duration. |
| File moves, goes missing or isn't synced | Offer **Relink**. Preserve notes, timestamps, imported captions and the original URL. Unlinking must leave the file intact. |
| Large collection lives outside the vault | Explore desktop-only file links after testing device-specific permissions. Keep absolute paths out of shared notes and exports. |

Before release, disconnect the test device, open a previously linked file, jump to a known moment and save a new note. Reconnect, rename the file and restore the link. Confirm no duplicate media or notes were created. A copy must already exist to recover playback after deletion.

#### Q3 2027 · Evaluate optional yt-dlp video downloads

Downloading video files is a separate research question for the later local media work. It isn't a feature commitment or part of 2.4.1. A community member already runs yt-dlp in a terminal and wants notes to point to files in a separate directory.

Compare linking an existing file with an explicit, one-video action using a separately installed [yt-dlp](https://github.com/yt-dlp/yt-dlp). Start with authorized test media. Check whether users need a download button once they can link and relink files. Keep the original URL, video ID and timestamp links usable without any external tool.

Before deciding, review platform terms, permissions, Obsidian review requirements and the maintenance cost on each desktop OS. Evaluate executable trust, configuration isolation, safe arguments without a shell, destination confirmation, disk space, sync exposure, cancellation and partial files. Exclude automatic downloads, credential or cookie collection and bundled binaries. Test missing tools, moved files and offline playback. Record a go or no-go decision with the evidence and keep manual linking independent.

### Q4 · Work across devices

Build on the Q1 iPad pilot and extend coverage to Android and cross-device workflows. Expand support claims only after the relevant tests pass.

- Test iPadOS and Android with touch, a hardware keyboard, rotation, backgrounding and interrupted saves. Check that the keyboard leaves capture and save reachable.
- Repeat the main workflow on macOS, Windows and Linux. Check keyboard navigation, screen reader labels, narrow windows and the minimum supported Obsidian version.
- Compare a public multi-author playlist over several refreshes. Test channel overlap, feed truncation, removal, backup and restore. Explain why a feed may omit older episodes.
- Test a large vault and a second device without the video attachment. Record startup and search times, confirm the note opens and check that missing media is easy to relink.

## Community review

Use the [desktop testing guide](COMMUNITY_TESTING.md) for the public baseline. Label preview reports with the build tested. Ask volunteers what they tried, which step slowed them down and whether they returned to the note a week later. Ask separately about tablet model, citation format and preferred media storage. Collect no private notes, watch history or local paths. Revisit priorities after each test round.

## Release decisions

- Keep subscriptions, local history, Markdown, Bases, optional thumbnails and OpenMarks working. No sign-in, new telemetry or mandatory API key.
- Don't infer external player positions. Keep 2.4.1 caption import manual. Require explicit opt-in for 2.6.0 automatic retrieval and limit it to captions users have permission to save. Explain how folders and sync affect privacy.
- Treat copied citation syntax separately from a live Zotero library connection. Don't create bibliography records without explicit user action.
- Before each release run unit, type, build, security and restore checks. Verify the compiled plugin in a disposable vault. Verify real players and device behavior separately. Keep public 2.0.1 available until release approval.
- After launch review missing search results, time to first saved note, lost drafts, broken links and repeated feature requests from voluntary reports. Record version, device and reproduction steps without private vault data.

## Historical test results

These entries describe successive builds. Later results supersede earlier findings for the same checks.

### Initial 2.3.0 checkpoint

The local development/2027 branch combines these iterations into a **2.3.0 preview**. Version numbers in the table mark scope. No intermediate releases were published. Read the [preview guide](PREVIEW.md) before testing.

| Iteration | Implemented and checked | Still needed |
| --- | --- | --- |
| First use | Three steps in an empty vault, direct installation link, automated action checks | Observe an unfamiliar user and confirm search from a fresh installation |
| Capture | In-player draft, capture button, editable time, keyboard save, manual fallback and simulated stale-time and failure checks | Verify embedded timing, player restrictions and seeking in Obsidian |
| Playlists | Recent public PL feeds, shared history, OPML and JSON round trips, overlapping source tests | Compare a real multi-author feed with YouTube over multiple refreshes |
| Research | Pasted text, TXT, SRT, VTT, local Markdown search, jump links and excerpts | Experience review with real transcripts and large vaults |
| Citations | Pandoc and bare citation keys from user input | Test existing ZotFlow citations in a research vault. Direct library integration remains outside the preview |
| Mobile and accessibility | Separate mobile bundle without the Mac launcher, touch sizing, keyboard thumbnails and focus styles | Real tablet, phone, screen reader and desktop compatibility checks |

### Evidence and limits

- Automated suite grew from 101 passing tests to 111. TypeScript and the desktop suite type check passed. Both compiled bundles passed startup checks in a simulated host.
- A compiled desktop test used real public feeds through a simulated Obsidian network adapter. Neural networks returned 10 entries and Google for Developers returned 15 on the primary feed. A separate parser check read 12 from Essence of calculus. These are feed snapshots. The first playlist request failed with HTTP 503 and succeeded on retry.
- Production npm audit found zero reported vulnerabilities. Obsidian lint recorded no errors and six existing warnings for fetch, settings and deprecated APIs. The strict zero-warning check remains open.
- Mac end-to-end testing stopped before UI assertions. The downloaded installer wouldn't mount. The installed binary exited during WebDriver startup. The minimum app target required an older installer and Insider access. Device and player checks are release gates.

The launch record is maintained separately by OffByDefault Security Labs. Avoid equating views or asset downloads with installs.

### Transcript preview 2.3.1

The [transcript workflow](TRANSCRIPTS.md) adds import by URL without a subscription, cross-caption phrase matching, paged results, selection down to individual words, and a picker for existing notes. An excerpt keeps the time of the first selected caption. Files remain readable after plugin removal. The 122-test preview and both compiled simulations passed. Live playback and vault checks remain open.

### In-memory drafts in 2.3.2

The embedded player and Video details share one in-memory draft per video in the current vault. Closing either editor preserves the timestamp, text and inserted citations until you save, clear both fields, reload OpenTube or close the vault. Unfinished notes aren't written to disk. The player suspends time capture when it reports another video ID. If a follow-up tab or link operation fails after a successful Markdown write, OpenTube reports that separately.

All 125 automated tests passed. Both compiled builds passed simulated startup and transcript UI checks. The release metadata check and both TypeScript checks passed. Six pre-existing lint warnings still fail the strict no-warning gate. The Mac player and physical mobile checks remain open.

For the next live check, type a timestamp and a note in the player, close it, reopen the video details and insert a citation. Save once. Confirm that the note contains a single timestamped entry and that the player reopens with an empty draft. Start a second draft and confirm that another video never displays it.

### Mac Lab validation · December 19, 2026

Build 3f70dd9 retains the preview version 2.3.2. Strict lint passed with zero errors and warnings. No lint rules were disabled. The optional API import uses its owning window's browser transport to reject redirects, omit credentials and support cancellation. Settings now expose searchable rows with a fallback for older hosts. A 1–6 selector replaces the deprecated slider tooltip.

All 127 automated tests passed, along with both compiled transcript simulations, the metadata check and TypeScript checks. On macOS with Obsidian 1.15.1, OpenTube Lab loaded 2.3.2 with 8 subscriptions and 170 videos. Settings search found the concurrent request limit and displayed its existing value of 3. A temporary draft and 1:23 timestamp were restored on the correct video and absent from a second one. Both fields were cleared afterward. No test note was saved. Live playback timing and mobile hardware tests remain open.

### Embedded playback on macOS · December 19, 2026

In OpenTube Lab on Obsidian 1.15.1, the 2.3.2 preview played a public video (17:06) inside Obsidian. The original build rejected a paused capture at 0:38 after 1.5 seconds and left 0:23 in the draft. A repeat listening request didn't refresh a paused clock. The corrected build retains a reported paused position until the player changes state. Running samples still expire.

| Action | YouTube elapsed | Captured |
| --- | --- | --- |
| Pause and wait | 0:10 | 0:10 |
| Seek forward while paused | 8:30 | 8:30 |
| Seek backward while paused | 1:22 | 1:22 |
| Resume and capture while playing | 1:32 | 1:32 |

The saved Markdown contained one labeled 1:22 entry for the same video with t=82s. Both draft fields cleared on save. At 1:37 the running capture still held 1:32 as expected. Playback was stopped and the extra draft cleared.

These are whole-second observations on one video. Immediately after the forward seek the button briefly showed the old position. The follow-up below supersedes this behavior. This run didn't measure subsecond accuracy, test restricted videos, or open the external link.

### Seek verification in OpenTube Lab · December 19, 2026

The button now reads **Capture time**. The editable field keeps the previous draft until the new capture completes. OpenTube ignores samples while buffering and briefly waits for player updates after leaving the iframe. Editing either field cancels a pending capture.

A 450 ms delay alone missed two paused seeks. The revised build allows up to 1.5 seconds for a changed position when the paused sample is old. An unchanged pause can still be captured. If the player hasn't reported a seek within that window, OpenTube can't distinguish it from an unchanged pause.

In Obsidian 1.15.1 on macOS, immediate captures matched YouTube at 8:33, 1:24 and 13:35. Three successive seeks ended at 5:42 and captured 5:42. During playback the target was 10:10 and the field held 10:10 as the clock advanced to 10:11. This test used the same 17:06 video. The draft was cleared without saving.

[Desktop 2.6 acceptance checks](QA-2.6.md)
