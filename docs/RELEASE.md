# OpenTube 2.0.0 release checklist

The GitHub release and Obsidian Community directory listing are separate. Check the directory for current availability.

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
(cd release && shasum -a 256 -c opentube-2.0.0-SHA256.txt)
```

The package script generates a fictional demonstration vault. Test in a disposable copy. The optional OpenMarks probe needs a separate trusted source checkout.

## Release status

Feature development is frozen. The feature work from 1.9.4 through 1.9.7 is combined in 2.0.0. See [test results](TEST_REPORT.md) for verification and outstanding checks.

Extract the source ZIP into a fresh folder. From that folder, run the build and tests, then run `node scripts/verify-compiled-plugin.mjs` against the packaged fictional vault. Compare the rebuilt main.js byte for byte with the release asset. Check all three installed files against the release directory. Keep live vault data out of the archives.

## Checks on a connected host

Use a fresh source extraction with the fictional demo vault. Run the full npm audit against the shipped lockfile before installing optional lint tools. Record the full audit separately from the production-only result. A failed request leaves the check open.

Run each desktop command separately. The minimum target reads minAppVersion from manifest.json and checks Markdown note creation without requiring Bases. The latest target includes Bases. A startup failure doesn’t count as a test pass.

```sh
npm run test:e2e:minimum
npm run test:e2e
```

In a second clean extraction, run npm ci and then install the optional lint tools without changing the shipped lockfile. Record the resolved versions with the results. Review all findings before publication. See the [official Obsidian ESLint configuration](https://github.com/obsidianmd/eslint-plugin).

```sh
npm install --ignore-scripts --no-save --package-lock=false eslint@9 @eslint/js@9 globals@17 typescript-eslint@8 eslint-plugin-obsidianmd
npm ls --depth=0 eslint @eslint/js globals typescript-eslint eslint-plugin-obsidianmd
npm run lint:obsidian
```

## Before public release

1. Run the desktop suite with npm run test:e2e. The manual light and dark Mac layout checks passed. Verify the minimum app version separately.
2. Start with an empty vault. Verify the startup text and network preferences. Add a public channel, refresh twice and restart. The Mac embed, Duck Player and timestamp link passed. Collect optional Premium and device results using [the tester guide](COMMUNITY_TESTING.md).
3. Export a JSON backup, restore into a second disposable vault, compare counts and verify both conflict choices. Copy Markdown notes independently.
4. The OpenMarks 0.2.15 live pair passed on macOS. Repeat save, reopen and duplicate checks if either plugin changes. Mobile is outside the scope of this desktop release.
5. The optional adapter uses internal OpenMarks storage methods. Recheck compatibility on upgrades. Run Obsidian-specific lint and resolve outstanding findings. The local metadata check doesn't establish directory eligibility or name availability.
6. Confirm author attribution, a public repository and unique directory ID. Publish only with authorization. Use tag 2.0.0 and attach main.js, manifest.json and styles.css individually. Submit through the community directory and resolve automated feedback.

[Obsidian submission guide](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin) · [Manifest](https://docs.obsidian.md/Reference/Manifest)


## Directory submission

Use [the plugin repository](https://github.com/ExploitedBlackDuck/obsidian-opentube). Keep personal vault data, private screenshots, recovery files and logs out of the repository. Review the manifest, license and README before submission.
