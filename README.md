<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="420" alt="Open Skydive">
  </picture>
</p>

<p align="center"><strong>Tell your desktop what to do. Take over with a click.</strong><br>Select an area, point out a control or fill a form across windows. Review clicks and typing before they run.</p>

<p align="center">
  <a href="https://github.com/Valen-Team/open-skydive/releases/tag/v0.3.0"><img src="https://img.shields.io/badge/download-v0.3.0-3067ED?style=flat&amp;labelColor=1E232C" alt="Download v0.3.0"></a>
  <a href="#download"><img src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-3067ED?style=flat&amp;labelColor=1E232C" alt="macOS, Windows, Linux"></a>
  <a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive.html"><img src="https://img.shields.io/badge/offline-try%20the%20canvas-187967?style=flat&amp;labelColor=1E232C" alt="Offline practice canvas"></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a><br>
  <a href="#download">Download</a> &nbsp;·&nbsp; <a href="#first-run">Quick start</a> &nbsp;·&nbsp; <a href="#workflows">Demos</a> &nbsp;·&nbsp; <a href="#privacy">Models &amp; privacy</a> &nbsp;·&nbsp; <a href="docs/performance.md">Benchmarks</a> &nbsp;·&nbsp; <a href="#build">Build</a>
</p>

<p align="center">
  <a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-en.mp4"><img src="docs/media/workshop-en.gif" width="880" alt="Voice selects a time. A click pauses the first save and the workshop moves to a larger room."></a>
  <br><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-en.mp4"><strong>▶ Change the booking · 26 s</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-en.mp4">▶ Compare four quotes · 25 s</a>
</p>

<a id="download"></a>

## Download

Start with the offline canvas if you want to try a command before installing. Desktop packages include the runtime. Local text commands need no account or API key.

| Platform | Get v0.3.0 | What to expect |
| --- | --- | --- |
| macOS · Apple silicon | [DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.dmg) · [PKG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.pkg) | Drag the app into Applications or use the package installer. Ad hoc app signature only. No Apple notarization. |
| Windows · x64 | [EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-windows-x64.exe) | Installs for the current user. Unsigned. Archive and simulated input checked. Live installation and control remain untested. |
| Linux · x64 | [Debian / Ubuntu](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive_0.3.0_amd64.deb) · [Portable](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive-linux-x64.tar.gz) | Unsigned. Use X11 for desktop control. On Wayland, use the practice canvas. |
| Browser | [Offline HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive.html) | Open locally. Type commands on a poster without sharing your desktop. |

[SHA-256 checksums](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/SHA256SUMS.txt) · [Verification, permissions and installation](docs/packaging.md) · [All releases](https://github.com/Valen-Team/open-skydive/releases)

Mac and Windows desktop control is experimental. The extracted Mac app passed practice and session-only connection tests. Keep system protections on if a download is blocked.

<a id="first-run"></a>

## Quick start

| Try this | Command |
| --- | --- |
| Change the practice poster | `Use sunset then change title to Cloud Nine` |
| Point at a control | `Circle Favorite` |
| Scroll a desktop page | `scroll down`, then `a little more` within 15 seconds |

**To stop**, move the mouse during execution or click outside the bar while a review is open. Press **Esc twice within one second** to leave desktop control. A stop cannot undo input already delivered.

<details>
<summary><b>Try a desktop action with approval</b></summary>

1. **Mark a real window.** Open a test document. Choose **Control desktop → Select area** and drag around part of your primary display. Keep **Local commands**, turn on **Guide only** and enable desktop control. Try `mark 500,500`. Each axis runs from 0 to 1000 within your selection.
2. **Find a label.** To try `circle "Save note"`, make that label visible and enable **Find labels with local OCR**. This needs Tesseract on your PATH with English language data. For Chinese, also install Simplified Chinese data and set `SKYDIVE_OCR_LANG=eng+chi_sim` before launch.
3. **Approve an action.** Turn off **Guide only** and try `click "Save note"` in your test document. Verify the highlighted target before pressing **Approve**. Local commands can also run a sequence such as `click "Enter title" then type "Practical Color Theory"`.

**Check keyboard focus.** The selection limits desktop images, OCR and pointer targets. Keyboard input still goes to the focused window, which can be outside the selection. Without a selection, capture covers the primary display. On macOS, grant Accessibility for input, Screen Recording for capture and microphone access for speech only when needed.

Typing, keyboard shortcuts, drags, double-clicks, right-clicks and OCR clicks always require desktop approval. Leave **Skip review for ordinary clicks** off to review ordinary clicks too. For OCR clicks the app checks for a unique match again after moving the pointer. A missing, duplicated or displaced label can cancel the click. These checks can still miss a screen change.

After a pause, type a correction or choose **Resume**. Issue a fresh command after an interrupted click.

</details>

<a id="workflows"></a>

## Two desktop demos

**Change a booking before it saves.** In the [opening clip](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-en.mp4), a synthetic voice selects the morning workshop. Six more people sign up. A click interrupts the pending save, then a typed instruction switches to the 30-seat room. The recorder checks that only the evening booking was written. Local speech, OCR and a final circle annotation all run offline.

**Compare four quotes across windows.** Eight field kits must arrive within two business days for at most $400. The lowest unit price misses the deadline. DeepSeek Flash receives text and positions from local OCR, then fills a second window. The recorder independently checks the result before and after saving.

[![Quote comparison and approval in two windows](docs/media/quotes-en.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-en.mp4)

**[Watch the 25-second comparison](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-en.mp4)** · [Full desktop view](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-full.mp4) · [Full booking view](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-full.mp4)

The winning draft is **Cedar at $387** including delivery (8 × $45 + $27). The app reported 8 actions, 17.70 seconds including approval waits and 10,303 tokens. Other runs can vary.

Both clips use real input events in isolated X11 windows with sample data and scripted approvals. The edits add captions and enlarge the active window and review panel. The looping previews run at 2×. [How the runs were verified](docs/testing.md)

<a id="local"></a>

## Local shortcuts and speech

**Local shortcuts** is enabled by default for desktop control. In local mode or with a non-Realtime model selected, exact single commands such as `scroll down`, `new tab` and `mark 500,500` run locally without a model request. With local OCR enabled, explicit quoted labels such as `circle "Save note"` can also run locally. Review rules and **Guide only** still apply.

Try placing the pointer over a scrollable page inside the selection. Submit `scroll down` with Enter, then send `a little more` as the next command within **15 seconds**. It scrolls a shorter distance in the same direction. Turn off **Settings → Local shortcuts** to disable this matching and follow-up. With a model enabled, unmatched requests may be sent to the provider. Choose **Local commands** to keep tasks offline.

**Voice is optional.** Return to **Practice canvas** in the desktop app and select **Settings → Download speech pack**. The installer downloads and verifies the [English and Mandarin speech model](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) (about 134 MB). It needs `curl` and `tar` with bzip2 support. Press the microphone to listen. **Stop** cancels the task. Press the waveform separately to end listening.

Muting local speech discards the current audio stream. The recognizer stays in memory for up to 45 seconds to speed up the next start.

**Settings → Pointer speed** also affects local speech. **Fast** uses a 320 ms trailing silence threshold. **Normal** and **Slow** use 550 ms. If a pause splits a sentence, switch back to **Normal**. These thresholds describe how the app detects the end of speech. Actual response time also depends on decoding, the chosen model and actions. [Performance checks and limits](docs/performance.md)

On the same Linux X11 test, median time from approving a click to the target receiving it fell from **352.3 ms to 58.8 ms**. Both versions hit 12 of 12 targets. This excludes speech and model time. In six synthetic voice samples, Fast ended recognition 150–300 ms earlier. Only two sentences transcribed exactly in either mode.

<a id="privacy"></a>

## Connect a model and control what it receives

1. From **Practice canvas**, open **Settings → Model connection**. Choose **OpenAI** or **Compatible service**. Enter the API key, model ID and, for a proxy, its HTTPS base URL. Local HTTP is allowed for loopback addresses. An optional second model shares the service and key.
2. By default, the connection lasts until you quit. For future launches, select **Remember with system encryption** if your system supports it. Choose **Use connection**. On Mac, select **Unlock saved connection** on subsequent launches. Saving or unlocking can prompt for access to the app’s own Keychain item. To work without Keychain, leave the box unchecked. Applying a session-only connection removes a previously saved connection.
3. Select the model under **Mode**. Read the destination and data notice before enabling it. A failed text request never switches to a screenshot model automatically.

| Mode | Data sent to the provider |
| --- | --- |
| Local commands | None. Optional OCR and local speech run on your computer. |
| DeepSeek Flash (`deepseek-v4.1-flash`) | Instructions, recent history and text with positions from local OCR, or the canvas controls and text. Desktop use requires Tesseract. |
| Other model IDs via Responses | Instructions, recent history and a screenshot per decision. |
| OpenAI Realtime | Sends instructions and streams audio whenever the microphone is on, including silence. Screen images are sampled only during detected speech or an active task. Sampling pauses while awaiting approval. This mode connects directly to OpenAI. Live endpoint testing is pending. |

OCR text can contain sensitive information. Use a trusted provider and test data. Providers may retain or bill requests. On X11, typing temporarily uses the clipboard and restores plain text when possible.

Expand the task summary for elapsed time, action counts and provider-reported token usage where available. The [in-memory report](src/activity.mjs) is separate from recent conversation history. **Forget history** clears that history. **Clear connection** removes the app's saved connection and restores the launch configuration, which may include environment credentials.

<a id="build"></a>

## Run from source and build

Use a graphical desktop, Node.js 22.12+ and npm. Keep optional platform dependencies enabled.

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

Use `npm run demo` for the browser canvas or `npm run build:demo` for the standalone HTML. `npm run voice:install` installs local speech. For launch-time configuration, see [`.env.example`](.env.example). Keep credentials out of version control and distributable files.

Run `npm test` for unit tests and `npm run test:desktop` on a graphical desktop. For browser tests, run `npx playwright-core install chromium` before `npm run test:ui`. Use a **private Xvfb display** for `npm run test:x11` and `npm run benchmark:x11` because they issue real input. [Testing details](docs/testing.md) · [Speech and desktop benchmarks](docs/performance.md)

<details>
<summary><b>Build an installer</b></summary>

The [installer builder](tools/build-installers.mjs) takes a target and an official Electron ZIP matching [package.json](package.json). Run the appropriate command from the checkout with the ZIP in the current directory. It checks the pinned checksum and writes installers and SHA-256 files to `out/`.

| Build host | Command |
| --- | --- |
| macOS with `codesign`, `pkgbuild` and `hdiutil` | `npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip` |
| Linux with `unzip` and NSIS (`makensis`) | `npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip` |
| Linux x64 with `unzip` and `dpkg-deb` | `npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip` |
| Linux x64 portable archive | `npm run package:linux` |

Cross-builds need the target's Koffi and Sherpa ONNX packages at the versions in the lockfile. Set `SKYDIVE_NATIVE_MODULES` to the directory containing those packages. Add `--check` after the ZIP to validate installer inputs without building. [Packaging details](docs/packaging.md)

The [session controller](src/session.mjs) rejects stale approvals and limits model tasks to 12 planning rounds and 36 actions. The [action protocol](src/actions.mjs) validates model output. Linux X11 has been tested on an isolated display. Treat macOS and Windows desktop control as experimental until verified on real systems.

</details>

[Earlier demos](https://github.com/Valen-Team/open-skydive/releases/tag/v0.2.0) · [Original benchmark](docs/benchmark.md)

Open Skydive is an independent implementation inspired by [OpenAI Skydive](https://openai.com/index/meet-skydive/). It has no affiliation with OpenAI. We used [REA](https://github.com/morluto/rea) to inspect public artifacts. [Evidence and limits](docs/observations.md)
