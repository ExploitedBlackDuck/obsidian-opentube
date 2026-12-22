# OpenTube 2.4.1 release checklist

Run the repeatable checks below with version 2.4.1. Use the QA branch `qa/opentube-2.4.1` for desktop checks. Review the results against the candidate commit. The historical 2.4.0 results below don't count as passes for this build.

Once the reviewed source is on main, run **Verify and attest OpenTube release files** manually. Check its commit SHA against the intended tag. Extract the workflow artifact and verify all three files before publishing.

```sh
for file in main.js manifest.json styles.css; do
  gh attestation verify "$file" --repo ExploitedBlackDuck/obsidian-opentube || exit 1
done
```

With release approval, attach only those three verified files individually to tag `2.4.1`. Keep test kits, ZIPs and checksum files out of release assets. Download the published files and repeat verification. Check the public scorecard and Community plugin update. Use the [2.4.1 notes](RELEASE_NOTES_2.4.1.md).

## Shared checks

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
(cd release && shasum -a 256 -c opentube-2.4.1-SHA256.txt)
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

Feature development is frozen. The candidate includes the 2.3.2 Lab feature set through edc2879. Limit changes to defects, security, tests, packaging and documentation. The prior public release is 2.0.1. Keep its assets available for recovery. See [test results](TEST_REPORT.md) for verification and outstanding checks.

Extract the source ZIP into a fresh folder. From that folder, run the build and tests, then run `node scripts/verify-compiled-plugin.mjs` against the packaged fictional vault. Compare the rebuilt main.js byte for byte with the release asset. Check all three installed files against the release directory. Keep live vault data out of the archives.

### Large library restore

Run the scale test separately from the parallel suite. It creates synthetic data in memory and can use around 1 GiB. It doesn't refresh feeds or modify a vault.

```sh
node --import tsx --import ./tests/setup.mjs --test tests/scale/takeout.test.ts
```

## Checks on a connected host

Use a fresh source extraction with the fictional demo vault. Run the full npm audit against the shipped lockfile before installing optional lint tools. Record the full audit separately from the production-only result. A failed request leaves the check open.

### Desktop tests on Windows and Linux

## Historical 2.4.0 workflow and results

The [desktop workflow](https://github.com/ExploitedBlackDuck/obsidian-opentube/blob/3597fa7b58310f9911bbb16f1838a9d1cb675e8c/.github/workflows/desktop-qa.yml) runs on a push to the dedicated `qa/opentube-2.4.0` branch. This exposes the source and logs publicly. Use only reviewed code and fictional test data. The workflow has read-only repository permissions and no release step.

From a Mac with the GitHub CLI, verify that the workflow is testing the intended commit. Wait for all four jobs and inspect the exact Obsidian versions in the logs.

```sh
git fetch origin qa/opentube-2.4.0
git diff --name-status FETCH_HEAD HEAD
git diff --exit-code FETCH_HEAD HEAD -- . ':(exclude)docs/**' ':(exclude)README.md' ':(exclude)tests/scale/capacity.ts'
run=$(gh run list --branch qa/opentube-2.4.0 --commit "$(git rev-parse FETCH_HEAD)" --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$run" --exit-status
gh run view "$run" --log | grep -E 'Desktop QA|passing|failing'
```

Review every difference. The exclusions above cover documentation and the standalone offline capacity probe. The hosted suite doesn’t run that probe. Stop if any other files differ and repeat the relevant checks.

A green run covers a fictional library and a synthetic CSV on hosted Windows Server and Ubuntu systems. Ask Windows 11 and Linux desktop users to verify the native file chooser and actual playback separately.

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

## Check the publication branch

Use a branch based on the current public main commit. The development checkout has separate history. Never force-push it onto main. Fetch main again before publication and verify ancestry, then compare the proposed tree against the reviewed candidate. Stop if either check fails.

~~~sh
git fetch origin main &&
git merge-base --is-ancestor FETCH_HEAD publish/2.4.0 &&
git diff --exit-code release/2.4.0 publish/2.4.0 --
~~~

## Before public release

1. Windows Server 2022 and Ubuntu 22.04 passed the desktop suite on 1.7.4 and 1.15.1. Repeat the matrix after code changes. The 1.7.2 runtime still needs an eligible host. Keep Mac verification manual while automated startup fails.
2. Mac checks passed for the welcome screen, direct 2.0.1 upgrade, network defaults, repeated public channel refreshes and vault restart. The full app restarted without a new diagnostic report. Mac embedded playback and forward and backward timestamp capture passed on 2.4.0. Duck Player results are historical. Collect optional Premium and device results using [the tester guide](COMMUNITY_TESTING.md).
3. The Mac UI passed JSON export, empty restore, local status preservation, singular conflict wording and explicit overwrite. Copy Markdown notes independently.
4. OpenTube 2.4.0 and OpenMarks 0.2.15 passed live save and duplicate checks on macOS. Repeat save, reopen and duplicate checks if either plugin changes. Mobile is outside the scope of this desktop release.
5. The optional adapter uses internal OpenMarks storage methods. Recheck compatibility on upgrades. Strict Obsidian lint passed for this candidate. Repeat after code changes. The local metadata check doesn't establish directory eligibility or name availability.
6. Review candidate labels and installation instructions against the version being published. Keep the community update announcement on hold until the update is visible.
7. Keep the existing directory ID and repository. Publish only with authorization. Use tag 2.4.0 and attach main.js, manifest.json and styles.css individually. Check the existing listing for release detection and review feedback.

[Obsidian submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin) · [Manifest](https://docs.obsidian.md/Reference/Manifest)


## Community announcement

When copying the notes into a GitHub release, replace relative file and image links with full URLs for the published tag. Check the rendered announcement and open the guide and player image before sharing it.

Include the [community thank-you](RELEASE_NOTES_2.4.0.md) in the GitHub release notes. After verifying that Community plugins offers 2.4.0, thank everyone who tested or commented in r/ObsidianMD in the release announcement. Mention timestamp capture, existing note tabs and the Takeout fix. Link to the illustrated guide and invite follow-up reports without requesting private exports.

## Directory submission

Use [the plugin repository](https://github.com/ExploitedBlackDuck/obsidian-opentube). Keep personal vault data, private screenshots, recovery files and logs out of the repository. Review the manifest, license and README before submission.
