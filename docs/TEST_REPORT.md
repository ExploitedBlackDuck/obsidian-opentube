# OpenTube 2.0.1 test status

OpenTube 2.0.1 targets Obsidian desktop. The DuckDuckGo option uses a macOS system command through Node.js.

On macOS with Obsidian 1.15.1, manual checks covered embedded playback, Duck Player, timestamp links and saving with OpenMarks 0.2.15. In a disposable vault, we created a packet loss note, checked that its `1:23` link ended in `&t=83s` and confirmed the same video appeared in OpenMarks. We also checked the light theme, Watch Later and compact list with remote thumbnails enabled.

The screenshots mix public YouTube videos with staged viewing statuses and fictional examples. The feed failure is simulated. The embedded player screenshot shows the preview before playback. The displayed counts and dates aren’t a live feed comparison.

We still need feedback on Windows, Linux and Obsidian 1.7.2. Premium behavior depends on the external browser session. Please see [community tests](COMMUNITY_TESTING.md) and the [release checklist](RELEASE.md).

## Directory release checks

The 2.0.1 build passed 101 automated tests, the desktop test suite’s type check and the compiled plugin smoke test with a simulated host. Those checks don’t establish compatibility with every desktop version. The live Mac examples above used the earlier candidate.

The 2.0.0 production dependency audit reported zero vulnerabilities. The full development audit reported 24 findings, including three critical and two high. The development packages aren’t distributed with the installed plugin. Obsidian lint reported zero errors and six warnings about network requests, settings and older UI methods. The strict zero-warning check remains open.
