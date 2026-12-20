# OpenTube 2.4.0 release checklist

The [community registry](https://github.com/obsidianmd/obsidian-releases/blob/master/community-plugins.json) listed `opentube` under `exploitedblackduck/obsidian-opentube` on December 19, 2026. GitHub reported a public repository with 2.0.1 as its latest release. The directory credits LanternSquid. Both the 2.0.1 and 2.4.0 manifests credit OpenTube Contributors.

## Screenshot review

Disable pointer capture before taking screenshots. Inspect each image at full size for mouse pointers, text cursors and hover tooltips. Retake any affected image before publishing it.

## Repeatable checks

Run these commands from the extracted source folder with Node and npm available.

```sh
npm ci
npm run build
npm run typecheck -- --noUnusedLocals --noUnusedParameters
node scripts/check-release.mjs
npm run typecheck:e2e
npm test
npm audit --omit=dev
npm audit
node scripts/package-release.mjs
(cd release && shasum -a 256 -c opentube-2.4.0-SHA256.txt)
```

The package script generates a fictional demonstration vault. The tester ZIP also includes fictional-library.json outside the plugin folder. Run the [offline restore steps](COMMUNITY_TESTING.md#test-a-restore-offline-in-about-two-minutes) with the extracted sample. To test the compiled export dialog, run `node scripts/verify-compiled-plugin.mjs --transcripts /path/to/test-dependencies` with linkedom installed in that separate test folder. Test in a disposable copy. The optional OpenMarks probe needs a separate trusted source checkout.

### Check the minimum API

Run this from the project root on a Mac with npm access. It keeps the older declarations outside the project. Repeat the desktop test separately.

```sh
api_dir=$(mktemp -d)
api_version=$(node -p 'require("./manifest.json").minAppVersion')
npm pack "obsidian@$api_version" --ignore-scripts --pack-destination "$api_dir"
tar -xzf "$api_dir/obsidian-$api_version.tgz" -C "$api_dir" package/package.json package/obsidian.d.ts
node scripts/check-release.mjs --minimum-api "$api_dir/package"
```

## Release status

Feature development is frozen. The candidate includes the 2.3.2 Lab feature set through edc2879. Limit changes to defects, security, tests, packaging and documentation. The public version stays at 2.0.1 pending approval. See [test results](TEST_REPORT.md) for verification and outstanding checks.

Extract the source ZIP into a fresh folder. From that folder, run the build and tests, then run `node scripts/verify-compiled-plugin.mjs` against the packaged fictional vault. Compare the rebuilt main.js byte for byte with the release asset. Check all three installed files against the release directory. Keep live vault data out of the archives.

### Large library restore

Run the scale test separately from the parallel suite. It creates synthetic data in memory and can use around 1 GiB. It doesn't refresh feeds or modify a vault.

```sh
node --import tsx --import ./tests/setup.mjs --test tests/scale/takeout.test.ts
```

## Checks on a connected host

Use a fresh source extraction with the fictional demo vault. Run the full npm audit against the shipped lockfile before installing optional lint tools. Record the full audit separately from the production-only result. A failed request leaves the check open.

### Desktop tests on Windows and Linux

Use a clean checkout or an extracted source archive. Run `npm ci` and `npm run build` first. The setup script writes test data into `demo-vault`, so only use it in a disposable copy.

```sh
node scripts/setup-demo-vault.mjs
npm run test:e2e:public
npm run test:e2e
```

The first run targets [Obsidian 1.7.4](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.7.4) and checks Markdown notes. The latest desktop run also opens a Base. Both runs check the loaded Obsidian API and plugin versions. Record the app and installer versions printed by the test, the operating system and any failures. A startup failure leaves that target unverified.

The manifest still declares [1.7.2](https://obsidian.md/changelog/2024-09-19-desktop-v1.7.2/), an early-access release. Keep `npm run test:e2e:minimum` for a host with access to that build. Passing on 1.7.4 doesn't verify 1.7.2. Keep account credentials out of the workflow.

The repository includes a manual workflow in `.github/workflows/desktop-qa.yml`. Once it's on the default branch, choose **Actions → Desktop release checks → Run workflow** and select the candidate branch. It runs four independent jobs across Windows and Linux. Each job checks startup and draft recovery in a simulated host before launching Obsidian. Linux also checks the minimum API declarations in the 1.7.4 job and uses a virtual display for desktop tests. The workflow uses a generated fictional vault. It doesn't publish releases or upload screenshots. Review all four logs before recording any desktop pass.

In a second clean extraction, run npm ci and then install the optional lint tools without changing the shipped lockfile. Record the resolved versions with the results. Review all findings before publication. See the [official Obsidian ESLint configuration](https://github.com/obsidianmd/eslint-plugin).

```sh
npm install --ignore-scripts --no-save --package-lock=false eslint@9 @eslint/js@9 globals@17 typescript-eslint@8 eslint-plugin-obsidianmd
npm ls --depth=0 eslint @eslint/js globals typescript-eslint eslint-plugin-obsidianmd
npm run lint:obsidian
```

## Before public release

1. Run the desktop suite on a compatible host. Automated Mac launches aborted during registration. Avoid retry loops. Verify 1.7.2 and the latest desktop release separately.
2. Mac checks passed for the welcome screen, direct 2.0.1 upgrade, network defaults, repeated public channel refreshes and vault restart. The full app restarted without a new diagnostic report. Mac embedded playback and forward and backward timestamp capture passed on 2.4.0. Duck Player results are historical. Collect optional Premium and device results using [the tester guide](COMMUNITY_TESTING.md).
3. The Mac UI passed JSON export, empty restore, local status preservation, singular conflict wording and explicit overwrite. Copy Markdown notes independently.
4. OpenTube 2.4.0 and OpenMarks 0.2.15 passed live save and duplicate checks on macOS. Repeat save, reopen and duplicate checks if either plugin changes. Mobile is outside the scope of this desktop release.
5. The optional adapter uses internal OpenMarks storage methods. Recheck compatibility on upgrades. Strict Obsidian lint passed for this candidate. Repeat after code changes. The local metadata check doesn't establish directory eligibility or name availability.
6. Keep the existing directory ID and repository. Publish only with authorization. Use tag 2.4.0 and attach main.js, manifest.json and styles.css individually. Check the existing listing for release detection and review feedback.

[Obsidian submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin) · [Manifest](https://docs.obsidian.md/Reference/Manifest)


## Directory submission

Use [the plugin repository](https://github.com/ExploitedBlackDuck/obsidian-opentube). Keep personal vault data, private screenshots, recovery files and logs out of the repository. Review the manifest, license and README before submission.
