# Contributing to OpenTube

Use a disposable desktop vault with sync disabled. Keep personal notes, exported libraries, clipboard contents and credentials out of issues and commits. Report sensitive findings privately using [the security guide](docs/SECURITY.md).

For a bug, include your operating system, Obsidian and OpenTube versions, steps to reproduce, expected behavior and actual behavior. Use public links or fictional examples. Check [the test guide](docs/COMMUNITY_TESTING.md) for common scenarios.

For a code change, start with Node 24 and run the following commands.

```sh
npm ci
npm run build
npm test
npm run typecheck:e2e
node scripts/check-release.mjs
```

Run the optional lint setup in [the release checklist](docs/RELEASE.md) in a separate checkout. Add a regression test for the behavior you changed. Include before and after screenshots for UI changes. Describe new network requests and vault access in the pull request. Keep generated bundles and local vaults out of commits.
