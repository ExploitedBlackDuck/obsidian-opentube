# OpenTube 2.4.1 desktop checks

On December 21, 2026, all 168 automated tests passed. A separate restore test covered 1,465 channels with 30 videos each. Strict Obsidian lint and the compiled plugin checks passed.

In Obsidian 1.15.1 on macOS, a temporary test plugin exercised 250 dashboard renders and 50 chooser cancellations in a disposable vault. A copy of the 2.4.0 library retained the same 29 visible video IDs across a vault reload. The saved DuckDuckGo preference changed to Ask every time. The driver recorded no errors or unhandled rejections. No new Obsidian crash reports appeared during monitoring.

A rebuild from the extracted source using the installed dependencies matched all three Mac-tested files byte for byte. These checks didn’t cover a full application restart, physical iPad, Windows or Linux.

---

# OpenTube 2.4.0 desktop candidate

December 20, 2026. Feature freeze at edc2879. The public release was 2.0.1 at the time of testing.

## Takeout CSV regression

A Windows 11 user running Obsidian 1.15.1 reported 1,465 rejected rows. Synthetic HTTP channel links reproduced the counts before the fix. The reporter confirmed that every channel URL in the original Takeout CSV began with HTTP. The private file was never collected. A preview with the corrected build on Windows is still needed to verify the actual rows.

On macOS with Obsidian 1.15.1, Choose File and Preview import in OT240 Upgrade showed 1,465 new, zero duplicate and zero invalid rows. The UTF-8 fixture used a BOM, CRLF and quoted titles with commas. Closing the preview left data.json byte-for-byte unchanged. Automated tests imported all rows, reloaded storage and identified 1,465 duplicates. The automated Windows Server preview passed. Confirmation with the reporter's Windows 11 export remains open.

### Additional Mac checks on the c0a2c81 plugin build

On Obsidian 1.15.1, a six-row CSV showed one new channel, two duplicates and three invalid rows. The preview identified one wrong column count, one invalid ID and one unsupported URL. A quoted German title retained its comma and accent. Changing files reset confirmation to Preview import. The next preview showed 1,465 new channels. Closing left the upgrade vault's plugin data unchanged.

With OpenMarks 0.2.15 in Pair QA, a save added one Markdown file. After a vault reload, Find or restore opened that file and reported it was already saved. Renaming the file inside Obsidian and repeating the lookup opened the renamed file. Restoring its name and deleting the test bookmark from OpenTube returned the card to Save link to OpenMarks. All seven original Markdown files and OpenTube data matched the baseline byte for byte. No new Obsidian crash report appeared during this run.

A separate Node test used memory storage on the Mac. It built a 43,137,227-byte JSON backup from 1,465 synthetic subscriptions and 43,950 fictional videos. Preview, restore, reload and repeated merge preserved channel assignments, watch status and Watch Later flags. The second merge skipped 43,950 duplicates. Peak process memory was 914 MiB in the first run. This includes the test fixtures and both libraries. The live dashboard test below used a separate synthetic fixture. Network refresh throughput remains unverified.

### Live large-library run on December 20, 2026

Obsidian 1.15.1 on a 16 GB Mac loaded 1,465 synthetic channels with 30 videos each in OT240 Upgrade. The test used a local copy of the plugin data, with startup refresh, automatic refresh and remote thumbnails off. It exercised the dashboard for about five minutes. It didn't fetch real feeds or run a prolonged soak.

- All Videos showed 120 of 43,950. The initial unwatched queue had 42,485 videos. Searching for the last channel returned 29 unwatched videos, 30 across all videos and one in history. Grid and compact list both rendered.
- Saving one lesson increased Watch Later from 1,465 to 1,466. It survived two vault reloads. Three rounds of All Videos, Watch Later and Watched History returned the expected counts each time. A disk comparison found all channel and video IDs intact. Of the titles, channel assignments, watch statuses and Watch Later flags, only the selected flag changed.
- Activity Monitor showed the same main process and renderer throughout. The renderer was identified by its change during the vault reload. The readings include Obsidian and its view. Sampling can miss peaks.

| Renderer checkpoint | Memory |
| --- | ---: |
| Original small library | 145.3 MB |
| First large queue | 471.5 MB |
| First reload, highest sample | 761.5 MB |
| Narrow search after first reload | 337.2 MB |
| Second reload, queue visible | 494.8 MB |
| End of each navigation round | 641.1, 630.3, 387.6 MB |
| Before restoring original data | 398.8 MB |
| About 35 seconds after restoring the small library | 139.8 MB |

Across 48 Activity Monitor samples, system swap stayed between 4.14 and 4.15 GB. Queue changes took 2.8 to 2.9 seconds from automated click to observing the expected count, including accessibility polling. These timings don't isolate rendering latency. One automated clear removed a single character. Later clears returned all 43,950 videos.

The original queue returned to seven items. The plugin directory and vault content outside the configuration directory matched the backup. No new Obsidian diagnostic report was found. The short run can't rule out a slow memory leak.

### 30-minute large-library stability run on December 20, 2026

The same Mac and unmodified candidate loaded the offline 43,950-video fixture for 30 minutes without a vault reload during the workload. Twenty-five rounds of All Videos, Watch Later, Watched History and Unwatched Queue returned the expected 43,950, 1,465, 1,465 and 42,485 videos on all 100 transitions. Six channel searches each returned 29 unwatched videos and clearing each restored the full queue. The test file remained byte-for-byte identical.

Activity Monitor supplied 126 process samples from launch through the last idle period. The Mac locked between the first round and minute 12. No process readings were available during that gap. Diagnostic checks continued every 15 seconds and found no new Obsidian report. The same main and renderer process IDs were visible before and after the gap. System-wide swap-out counters showed no increase from minute 5 through the end.

| Activity Monitor reading | Renderer |
| --- | ---: |
| Before loading the fixture | 141.7 MB |
| Highest observed during the run, first round | 712.7 MB |
| First reading after unlock | 321.4 MB |
| Minutes 15 to 20 | 590.7 to 644.8 MB |
| Minutes 20 to 25 | 595.8 to 661.6 MB |
| Minutes 25 to 30 | 639.8 to 682.8 MB |
| End of final idle period | 658.0 MB |
| 81 and 87 seconds after restoring the small library | 185.2 MB |

The main process peaked at 209.7 MB in the samples. Renderer readings include Obsidian itself. Later readings trended higher under repeated navigation. This run doesn't establish whether the growth would continue over several hours. The original seven-item queue returned after restoring the small library. The plugin directory and vault content outside the configuration directory matched the backup.

### One-hour large-library run on December 20, 2026

OpenTube 2.4.0 ran in OT240 Upgrade on macOS with Obsidian 1.15.1. The dashboard stayed loaded for 60 minutes with the offline 1,465-channel, 43,950-video fixture. Network refreshes and remote thumbnails stayed off. No vault reload occurred during the workload.

All 200 verified transitions returned the expected heading and count. Each queue had 50 verified visits. One additional attempt was excluded when another vault came to the front. Navigation paused until the intended dashboard was active again. Each of six channel searches found 29 unwatched videos. Clearing the search restored 42,485. The fixture matched byte for byte at the end.

Activity Monitor supplied 230 paired samples from launch through the final check. The same main process and renderer IDs remained visible. These are intermittent process readings including Obsidian, so peaks between samples could be higher. The main process reached 226.1 MB. The renderer reached 869.6 MB in the first minute and dropped to 379.9 MB after the first idle period.

| Renderer checkpoint | Memory |
| --- | ---: |
| Small library before the run | 185.2 MB |
| Near 10 minutes | 676.3 MB |
| Near 20 minutes | 673.8 MB |
| Near 30 minutes | 711.4 MB |
| Near 40 minutes | 671.1 MB |
| Near 50 minutes | 674.8 MB |
| End of hour | 676.7 MB |
| 76 and 81 seconds after restoring the small library | 194.1 MB |

The renderer showed no sustained increase across these checkpoints. System-wide swap writes occurred during both activity and idle periods. The counters don't identify which app wrote the pages. Checks about every 15 seconds found no new Obsidian diagnostic reports. The original seven-item queue returned and the plugin directory and vault files outside the configuration directory matched the backup. This run didn't cover network refresh performance or multi-hour use.

## Live Mac checks

On Apple silicon with Obsidian 1.15.1, the Lab upgraded from the 2.3.2 preview and reopened with 170 videos. The PocketTube import button was disabled without a file. Overwriting local viewing status was off. An unrelated domain containing a valid video ID was rejected.

The first attempt to open an existing standalone note after restart activated the tab but left a misleading error in the dialog. The fix loads a deferred tab first and verifies its path before and after reveal. After another reload, both a short link and a full link opened the same single tab and dismissed the dialog. The three existing Markdown notes and plugin data matched their pre-upgrade SHA-256 checksums.

The activity panel reported zero feed, channel, API, player and external launch events for the final note-only run. The Lab had thumbnails enabled and reported six thumbnail loads including possible cache hits. These counters cannot establish network silence. Closing the panel returned keyboard focus to its button.

### Playback, pairing and backup follow-up

On the installed 2.4.0 candidate in Obsidian 1.15.1, the paused player and captured field agreed at 0:28, after jumping forward to 1:22 and after jumping back to 0:12. These are settled, whole-second readings. They don't measure the interval during a seek. We cleared the test timestamp and checked all three Lab note hashes again.

In the disposable Pair QA vault, OpenTube upgraded from 2.0.0 alongside OpenMarks 0.2.15. Saving a fictional video created one Markdown bookmark. Find or restore opened that file and reported it was already saved. The only library changes were that video's bookmark flag and reference plus the capture key default. All existing Markdown files were unchanged.

We exported the verified 2.0.1 demo data using the candidate's JSON exporter. The live file picker and preview found one viewing conflict and no new channels or videos. Keeping local status skipped all 11 existing videos. The saved library matched its pre-merge JSON and the local watched flag survived. The preview used plural wording for a single conflict.

### Crash observations

Six earlier Obsidian reports recorded SIGABRT during macOS app registration. Four listed ChromeDriver as parent. These traces don't establish a plugin cause. No new Obsidian diagnostic reports appeared during the running-app playback, pairing or merge checks. This doesn't establish cold-start stability. Avoid repeated automated launches on this Mac until the launch failure is understood.

### Interface refinement during feature freeze

On macOS with Obsidian 1.15.1, we reloaded only OpenTube in two test vaults. At 1024 × 800 in dark mode the first grid row moved from about y=414 to y=246. The queue label fit, all four card actions fit on one line and the note editor and primary action were visible together. We expanded the metadata section, checked both native menus, switched layouts and filtered to Continue watching. The approved embed paused at 0:04 and Capture time returned 0:04. We cleared the temporary timestamp. The existing OpenMarks bookmark reopened from the card menu.

The light theme Lab had 170 videos. Its queue displayed 120 of 169 before and after reload. We checked real thumbnails and adjusted compact list alignment after long titles pushed actions onto another line. We verified the updated styles in both vaults. Both plugin data files matched their backups and the three Lab note hashes matched. No new Obsidian crash reports appeared during these checks.

German labels and the collapsed metadata layout were checked in the compiled simulation. The desktop suite was type-checked. WebDriver wasn't relaunched after the earlier startup failures. Older host tests remain open.

### Mac clean install and direct upgrade

On December 19, 2026, Obsidian 1.15.1 showed OpenTube 2.4.0 in an empty disposable vault. The dashboard displayed “Take your first video note”, Add channel and Import library. In a separate vault we changed Watch Later in 2.0.1, closed that window, replaced the three plugin files and reopened it. The new library menu appeared and the changed flag survived. The saved data matched the pre-upgrade file byte for byte. No new Obsidian crash reports appeared during these checks.

Window focus shifted to another vault before we could verify the native export and restore. We stopped desktop input. The subsequent import wording fix passed the compiled dialog test for zero conflicts and one conflict. A disk test with a copy of the Mac data restored four channels, four collections and 11 videos. Both conflict choices survived reload. Both disposable vaults were subsequently updated and reloaded for the following tests.

### Live JSON restore and refresh on macOS

On Obsidian 1.15.1, we saved a JSON backup through the Mac save dialog and selected it from the welcome screen in the empty vault. The preview reported four new channels, 11 new videos and zero conflicts. The restored library matched the original four channel IDs, four collection IDs, 11 video IDs, viewing flags, note paths and channel assignments. Remote thumbnails, startup refresh and automatic refresh stayed off.

Changing one Watch Later flag produced “1 status conflict”. Enabling overwrite cleared the preview and required another preview. The merge added zero videos and restored the exact saved data file. This checks library metadata. Markdown files need a separate backup.

We added a public channel without an API key. The feed contained 15 entries. The dashboard and disk showed 17 saved videos for this channel. Two channel refreshes added no duplicates. After closing and reopening the vault, the third refresh succeeded. All 28 video IDs, five channel IDs, four collection IDs, viewing flags, note paths and channel assignments survived. Counts describe this test only.

The app log and new process lock confirmed a subsequent full restart. Both test vaults were registered as open with the OpenTube dashboard saved. No new Obsidian crash report appeared during these checks.

### Minimum API compatibility

The first compile against the Obsidian 1.7.2 declarations flagged the optional draft storage, language and settings update APIs. We corrected their TypeScript definitions and retained the existing runtime checks. Both minimum and current type checks passed. The resulting JavaScript matched the live Mac builds byte for byte. An actual 1.7.2 desktop run is still needed.

### First-run walkthrough and settings

On Obsidian 1.15.1 for Mac, the three illustrated steps and thumbnail switch fit in a 1024 × 800 window with the file explorer open. The switch started off. Mouse and space-bar activation changed it without enabling automatic refresh or startup refresh. Cancelling Guided setup discarded the pending change. Saving updated the welcome screen and persisted across reload.

The main settings page showed seven rows and an Advanced settings entry. We opened the advanced page, verified the network and OpenMarks controls and returned to the main page. Guided setup replayed the walkthrough in an existing library. After restoring the test data, All Videos showed 28 of 28. Both test vaults matched their previous library files byte for byte. No new Obsidian crash report appeared. The older collapsible settings layout was checked in a simulated host only.

### Populated library thumbnail check

In the restored Mac test vault, remote thumbnails were off. Enabling them displayed both reported channel thumbnails. After reload the dashboard showed the switch on and 17 image elements for that channel. Switching off removed all 17. Switching on in compact list restored them and returning to grid preserved the choice. We visually checked two images. The fictional demo has no real artwork. Both refresh settings stayed off. No new Obsidian crash report appeared during this check.

The offline simulation also checks a failed feed image, one fallback attempt, invalid sources and opt-out. The desktop suite now checks that a populated fictional library starts with the switch off and no thumbnail images in either layout.

### Bookmark removal on macOS, December 20

On Obsidian 1.15.1, reopening the upgrade vault cleared a missing Markdown bookmark reference. We saved a new fictional bookmark, cancelled removal, cleared only its saved status and saved again. OpenTube found the original file. Deleting that test bookmark from Video details returned the menu to **Save link to OpenMarks**. We recreated it and moved it out of the vault externally. The saved status cleared without restarting. The final library differed from the baseline only in the stale bookmark fields and the default capture key.

With OpenMarks 0.2.15 enabled in Pair QA, we saved a new fictional bookmark through the plugin, checked its path and removed it through the card menu. All seven existing Markdown files matched their backups byte for byte. Video records and settings matched the baseline. No new Obsidian diagnostic report appeared during the checks. The file and folder rename checks ran in automated tests.

### Import and restore checks on December 20

In OT240 Upgrade on Obsidian 1.15.1 for Mac, a pasted synthetic subscriptions CSV showed one new channel, one duplicate and one invalid row. An empty JSON backup defaulted to keeping local statuses. Changing the overwrite option invalidated the preview. The next preview explicitly described replacement. Both dialogs were closed without merging. The library file matched the baseline byte for byte. No new Obsidian crash report appeared.

Automated tests rejected an outdated preview when two videos exchanged conflict status and when a change occurred during the recovery write. A compiled simulation checked the German warning, a fresh preview and CSV confirmation. Native German review and a current real-world export remain open.

## Security and build checks

- All 166 unit tests passed. Strict Obsidian lint, TypeScript including unused declarations, desktop test type checking, version checks and API annotation checks passed. The separate lint workspace used the candidate source and manifest.
- Initial npm audit found 24 affected development packages and no production findings. Overrides pin cross-spawn, tar, css-what, glob and minimatch. Both audits reported zero known findings after a clean install. Several pins cross major versions. Recheck runner compatibility before release.
- Both bundles contain 48 local source inputs. Desktop external imports are obsidian and child_process. The optional Mac launcher uses a fixed executable, separate arguments and shell disabled. The simulated mobile build imports only obsidian. No mobile package is proposed for publication.
- Reviewed the embedded message sender, origin and time checks, the optional API transport and draft storage. Optional API requests use a header and omit credentials, referrers and redirects. Recovery is opt-in and stores readable text locally. This review isn't an independent security audit.
- Compiled simulations passed for both targets, including transcript search with 20,000 synthetic captions, duplicate prevention, recovery and PocketTube preview. The PocketTube fixture is synthetic.

## Packaging and upgrade rehearsal

Before the import wording fix, the desktop source archive rebuilt byte-for-byte against the installed Lab assets. The extracted project passed all 158 tests and the compiled desktop simulation. The plugin ZIP contains only main.js, manifest.json and styles.css under opentube/. The source kit includes generated demo data.

A separate in-memory test loaded the checksum-verified 2.0.1 demo data into the candidate store, exported JSON and merged it twice into a fresh store. The four channel IDs, four collection IDs and 11 video IDs matched. Channel placement, viewing flags and note paths were unchanged. A second test used the compiled plugin with a simulated host and separate disk folders. It restored the exported file into empty storage, flipped one Watch Later flag, kept it through a merge and reload, then restored the backup flag with overwrite enabled. The final file matched the original IDs, channel assignments, viewing flags and note paths. Neither test covers a live empty-vault restore.

### Backup regression and community kit

A simulated host loaded the checksum-verified 2.0.1 bundle, changed Watch Later and confirmed a disk write. The 2.4.0 bundle reopened that folder. Export and restore preserved all four channels, four collections and 11 videos, including the changed flag. A separate compiled dialog test intercepted the JSON Blob before the OS download. It checked the preview, a fresh merge, retaining local status and restoring the backup status. Changing overwrite invalidated the old preview.

The tester kit now includes a fictional library outside the plugin folder. The extracted sample passed the same disk restore and conflict checks. These tests don't cover the native save dialog, a live vault upgrade or cold startup.

## Windows and Linux desktop results on December 20, 2026

[All four hosted jobs passed](https://github.com/ExploitedBlackDuck/obsidian-opentube/actions/runs/50652464006) on QA commit `3597fa7`. The job logs confirmed matching installer and app versions.

| Hosted desktop | Obsidian 1.7.4 | Obsidian 1.15.1 |
| --- | --- | --- |
| Windows Server 2022 | 5 of 5 passed | 5 of 5 passed |
| Ubuntu 22.04 with Xvfb | 5 of 5 passed | 5 of 5 passed |

Each job also passed 166 unit tests and the 43,950-video restore test. Desktop checks covered startup, thumbnail defaults, a synthetic 1,465-row HTTP Takeout CSV through the file input, filtering, layout switching, viewing status, Markdown notes, settings and theme changes. Only the newer version checked Bases.

The [initial run](https://github.com/ExploitedBlackDuck/obsidian-opentube/actions/runs/50651347549) exposed a focus problem on both 1.7.4 hosts. Escape cleared search but activated a Markdown tab. Using the dashboard's Obsidian keyboard scope for search Escape fixed the problem. The regression test checks that all 11 videos return, focus stays on the dashboard and the grid button works. The same sequence passed manually on macOS 1.15.1 in OT240 Upgrade. The library file stayed byte-for-byte unchanged and no new Obsidian diagnostic report appeared. The earlier Mac stability runs preceded this keyboard fix.

## Offline capacity checks on December 20, 2026

Each run used a separate Node 25.9.0 process, 1,000 fictional channels and temporary JSON files. All runs passed. After saving one Watch Later change and reopening the library, we exported a backup, previewed it and restored it to a separate file. We reopened that file and checked every video's channel, viewing status and Watch Later flag.

| Videos | Load | Sort and verify | ID search | Save | Reload | Backup bytes | Restore, reload and verify | Peak RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100,000 | 580 ms | 704 ms | 67 ms | 512 ms | 653 ms | 74,580,903 | 3,115 ms | 1,405 MiB |
| 250,000 | 1,264 ms | 1,874 ms | 197 ms | 1,492 ms | 1,452 ms | 185,892,974 | 6,259 ms | 2,535 MiB |
| 500,000 | 2,371 ms | 3,357 ms | 302 ms | 4,470 ms | 4,706 ms | 371,413,092 | 14,644 ms | 3,332 MiB |

These are single runs. Peak memory includes fixture generation, the backup and both stores. The restore column excludes export and preview. The test doesn't run Obsidian, render thumbnails or refresh feeds. The largest live dashboard test remains 43,950 videos. We haven't established a maximum supported library size.

To reproduce, run one size at a time with several GiB of free memory and space for two library files. Replace 100000 with 250000 or 500000 for larger runs.

```sh
node --max-old-space-size=3584 --import tsx --import ./tests/setup.mjs tests/scale/capacity.ts 100000 --backup
```

## December 20 packaging verification

A fresh extraction of the 2.4.0 source ZIP passed a clean dependency install, build, strict unused checks, desktop test type checks, release validation and all 166 unit tests. Compiled startup and draft recovery passed. The rebuilt main.js matched the staged release byte for byte. Both npm audits returned zero known vulnerabilities.

[GitHub Actions run 50652464006](https://github.com/ExploitedBlackDuck/obsidian-opentube/actions/runs/50652464006) passed on commit 3597fa7. Subsequent changes cover documentation, screenshots and the standalone capacity probe. No shipped plugin code changed.

## Open release checks

Obsidian 1.7.2 passed the API type check. Its early-access runtime remains unverified. The automated Mac launcher failed before UI assertions, so Mac desktop evidence comes from manual testing. The hosted runs didn't exercise external playback, the native file chooser or the reporter's real Windows 11 export.

Get Windows and Linux feedback. Validate an anonymized PocketTube export and German wording before claiming full compatibility. Prior preview results are recorded in the [roadmap](OpenTube-2027-Roadmap.md).

## Historical 2.0.1 results


OpenTube 2.0.1 targets Obsidian desktop. The DuckDuckGo option uses a macOS system command through Node.js.

On macOS with Obsidian 1.15.1, manual checks covered embedded playback, Duck Player, timestamp links and saving with OpenMarks 0.2.15. In a disposable vault, we created a packet loss note, checked that its `1:23` link ended in `&t=83s` and confirmed the same video appeared in OpenMarks. We also checked the light theme, Watch Later and compact list with remote thumbnails enabled.

The 2.4.0 guide shows public videos and fictional test data on macOS. The player images show playback options and the note controls. Here we used David Bombal’s channel for the dashboard example only. The displayed counts and dates aren’t a live feed comparison.

We still need feedback on Windows, Linux and Obsidian 1.7.2. Premium behavior depends on the external browser session. Please see [community tests](COMMUNITY_TESTING.md) and the [release checklist](RELEASE.md).

## Directory release checks

The 2.0.1 build passed 101 automated tests, the desktop test suite’s type check and the compiled plugin smoke test with a simulated host. Those checks don’t establish compatibility with every desktop version. The live Mac examples above used the earlier candidate.

The 2.0.0 production dependency audit reported zero vulnerabilities. The full development audit reported 24 findings, including three critical and two high. The development packages aren’t distributed with the installed plugin. Obsidian lint reported zero errors and six warnings about network requests, settings and older UI methods. The strict zero-warning check remains open.
