# Changelog

All notable changes to OpenTube are documented in this file.

## [2.0.0] - Release candidate

- Added guided setup, session activity totals, channel recovery guidance and a keyboard shortcut reference.
- Added three verified recovery copies and a way to preview them in Import / Export.
- Added manual retention review for archived watched videos. The default keeps all videos.
- Improved focus visibility, touch targets and request error handling.
- Combined the planned 1.9.4 through 1.9.7 work into one candidate. See docs/TEST_REPORT.md for open checks.

## [1.9.3] - 2026-12-17

- Preview OPML channels, folders, duplicates and skipped feeds before making changes. Save confirmed imports in one batch.
- Updated settings headings and installation instructions.

## [1.9.2] - 2026-12-17

- Added Play with… on cards and in video details. The chooser waits for a selection before contacting a player.
- Added Ask every time and Copy link. Existing playback preferences stay intact.

## [1.9.1] - 2026-12-17

- Check both public feeds on regular subscriptions and show the total saved count per channel.
- Add a DuckDuckGo for Mac playback option, Premium sign-in guidance and a Close player button.
- Update the video count immediately after Show more.

## [1.9.0] - 2026-12-17

- Filter by Videos, Shorts and Live. Correct inferred formats and add times from Video details.
- Choose browser or embedded playback. Show available durations in a responsive grid of up to three columns.
- Schedule channel checks separately and group automatic upload notices.
- Check an alternate feed or import CSV history without a key. Keep the optional API import available separately.

## [1.8.0] - 2026-12-17

- Edit a channel URL and refresh in one action. Links ending in /videos request the experimental long-form playlist.
- Import 30 or 50 recent uploads with a one-time YouTube Data API key.
- Try the embedded player or open a video in the browser.

## [1.7.1] - 2026-12-17

- Dashboard changes to viewing status and Watch Later now update linked Markdown notes automatically. OpenTube checks the video ID and preserves the note body and other properties.
- Enabling remote thumbnails now displays images for previously saved videos without a feed refresh. Image requests remain off by default.
- Channel settings now explain that excluding Shorts affects future refreshes and keeps saved videos.

## [1.7.0] - 2026-12-17

Prepare a local release candidate with reproducible build checks, release hashes and a manual test plan.

## [1.6.1] - 2026-12-17

Align manifest and command labels, use pane-local documents, and verify release metadata before packaging.

## [1.6.0] - 2026-12-17

Start new vaults with manual checks and local placeholders. Explain network access and video note shortcuts.

## [1.5.3] - 2026-12-17

Preserve existing Bases, guard write paths, escape feed formatting and discard imported cache validators.

## [1.5.2] - 2026-12-17

Validate JSON backups and preview new records and status conflicts before merging.

## [1.5.1] - 2026-12-17

Combine pending writes into one snapshot and avoid repeated collection scans in the dashboard.

## [1.5.0] - 2026-12-16

Provide keyboard navigation for library rows, expose controls on touch devices and respect reduced motion.

## [1.4.2] - 2026-12-16

Pin favorite channels above collections without moving them. Preserve favorites on restart and in JSON backups.

## [1.4.1] - 2026-12-16

Add manual timestamp links to video notes. Validate note identity before updating existing Markdown files.

## [1.4.0] - 2026-12-16

Support OpenMarks 0.2.15 storage, preserve collection paths, and locate existing bookmark notes across YouTube URL variants.

## [1.3.1] - 2026-12-16

Select individual videos, loaded results or all matches. Change viewing status or Watch Later with one save.

## [1.3.0] - 2026-12-16

Save named, live queues with their filters and sort order. Include saved searches in JSON backups.

## [1.2.1] - 2026-12-16

Add searchable channel health with individual retry and last successful checks.

## [1.2.0] - 2026-12-16

Redesign the dashboard with a collapsible library, responsive search controls, and live queue shortcuts.

## [1.1.2] - 2026-12-16

Warn about unsaved changes, retry writes and preserve previous videos if a channel cannot be reverified.

## [1.1.1] - 2026-12-16

Show refresh progress, limit queued work and retry failed subscriptions separately. Skip paused channels and share overlapping refresh requests.

## [1.1.0] - 2026-12-16

Preview YouTube subscriptions CSV files offline. Review new, duplicate and invalid rows before importing in one batch.

## [1.0.2] - 2026-12-16

Limit bulk badge clearing to videos matching the current queue, collection and filters. Preserve existing channel assignments during OPML reimport.

## [1.0.1] - 2026-12-16

- Add a channel or import a library directly from the empty dashboard.
- Offer a manual refresh after importing subscriptions and show progress while checking feeds.
- Explain empty queues and let readers clear filters without losing the selected channel or collection.
- Preserve keyboard activation for focused buttons.

## [1.0.0] - 2026-11-24

### Added
- **Core Subscriptions & Feed Engine**:
  - Add YouTube channels via channel URL, `UC...` channel ID, `@handle`, legacy `/c/` or `/user/` URL, or public Atom feed URL without Google OAuth or an API key.
  - Pure script-safe YouTube Atom 1.0 + Media RSS parser with HTML/script stripping, entity decoding, and canonical watch URL reconstruction.
  - Optional Shorts exclusion via YouTube `UULF` long-form playlist feeds.
- **Viewing Statuses & Local Queue**:
  - Track `New`, `Unwatched`, `Watching`, `Watched`, and independent `Watch Later` flags locally in `.obsidian/plugins/opentube/data.json`.
  - Opening a video on YouTube records `lastOpenedAt` only and never marks a video as Watched.
  - Preserve previously discovered videos when they drop off YouTube's ~15-item Atom feed.
  - Never reset local viewing status or Watch Later state on feed refresh.
- **Dashboard Interface & Keyboard Navigation**:
  - Dedicated Obsidian `ItemView` dashboard with nested collections sidebar, per-channel and rolled-up New counts, Unwatched Queue, Watch Later, Watched History, and All Videos views.
  - Thumbnail Grid and Compact List modes with native Obsidian Light and Dark theme variables.
  - Search across saved metadata plus filters for channel, nested collection, viewing status, and publication date.
  - Full keyboard navigation (`j`/`k`, Arrows, `Enter`/`o`, `w`, `p`, `u`, `l`, `n`, `b`, `v`, `/`, `r`, `Escape`).
- **Update Reliability & Security**:
  - Bounded concurrency and per-host minimum request interval rate limiting.
  - Strict allowlisting of YouTube HTTPS endpoints and `ytimg.com` thumbnail CDNs.
  - Graceful error tracking with cached feed retention and `304 Not Modified` support.
  - Configurable auto-refresh (foreground only while Obsidian is running) and configurable remote thumbnail loading.
- **Obsidian & OpenMarks Integration**:
  - Create and non-destructively update Obsidian Bases-compatible Markdown video notes (preserving user body and custom frontmatter).
  - Automatic generator for `OpenTube Videos.base` with Unwatched Queue, Watch Later, Watched History, and All Videos views.
  - Optional duplicate-free export of canonical YouTube video links into OpenMarks.
- **Portability & Testing**:
  - JSON full-library backup import/export and OPML 2.0 subscription import/export with nested collections.
  - Automated Vitest suite covering URL validation, channel resolution, Atom parsing, rate limiting, refresh resilience, persistence/restarts, 10,000-video scale, import/export, notes/Bases, OpenMarks deduplication, and keyboard navigation.
