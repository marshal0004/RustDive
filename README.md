<div align="center">

# Open Skydive

**Give a command by voice or text, check the target on screen and take over at any time.**

[**Downloads**](https://github.com/Valen-Team/open-skydive/releases/latest) · [**Compare quotes ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4) · [**Change an agenda ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4) · [**简体中文**](README.zh-CN.md)

</div>

## Install

This guide covers **0.3.0**. Open [GitHub Releases](https://github.com/Valen-Team/open-skydive/releases) and check the version and **Assets** list. Choose one download for your computer. The desktop packages include Electron. You can start with text, without an account, API key, microphone or speech download.

| Computer | Download and open | Before you start |
| --- | --- | --- |
| macOS · Apple silicon (arm64) | Open the `.dmg` and drag **Open Skydive** to **Applications**, or run the `.pkg` installer. | The app has an ad hoc signature only. There is no Developer ID signature or notarization. macOS may block installation or launch. |
| Windows · x64 | Run the `.exe` installer under your own account. Open **Open Skydive** from the Start menu. | The installer is unsigned. The Win32 driver has automated tests with simulated input. Installation and desktop control have **not been tested on live Windows**. |
| Debian or Ubuntu · x64 | Open the `_amd64.deb` file with your package installer. Launch **Open Skydive** from the applications menu. | Use an X11 session for desktop control. On Wayland, use the practice canvas. |
| Linux · x64 portable | Extract `open-skydive-linux-x64.tar.gz`, keep the files together and run `./open-skydive` inside the folder as your regular desktop user. | Requires glibc, Electron system libraries and working Chromium sandbox support. [Portable setup](docs/packaging.md) |
| Browser | Open `open-skydive.html` locally. | The offline canvas accepts typed commands and changes only the poster. |

**Check your download.** Compare the file's SHA-256 digest with the matching `.sha256` from the same release. This catches a mismatched or damaged file. It does not verify the publisher. If your system blocks the app or you are unsure of the source, keep security protections enabled and try the [offline canvas from v0.3.0](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive.html).

## Try it safely

1. **Change the poster.** In **Practice canvas**, type `Use sunset then change title to Cloud Nine`, then `Circle Favorite`. The poster is the only target.
2. **Mark a real window.** Open a test document. Choose **Control desktop → Select area** and drag around part of your primary display. Keep **Local commands**, turn on **Guide only** and enable desktop control. Try `mark 500,500`. Each axis runs from 0 to 1000 within your selection.
3. **Find a label.** To try `circle "Save note"`, make that label visible and enable **Find labels with local OCR**. This needs Tesseract on your PATH with English language data. For Chinese, also install Simplified Chinese data and set `SKYDIVE_OCR_LANG=eng+chi_sim` before launch.
4. **Approve an action.** Turn off **Guide only** and try `click "Save note"` in your test document. Verify the highlighted target before pressing **Approve**. Local commands can also run a sequence such as `click "Enter title" then type "Practical Color Theory"`.

**Take over.** Move the mouse during execution to pause. While a review is open, click outside the control bar. Type a correction or choose **Resume**. If a click was interrupted, issue a fresh command. Press **Esc twice within one second** to exit desktop control. Stopping cannot undo input already delivered.

**Check keyboard focus.** The selection limits desktop images, OCR and pointer targets. Keyboard input still goes to the focused window, which can be outside the selection. Without a selection, capture covers the primary display. On macOS, grant Accessibility for input, Screen Recording for capture and microphone access for speech only when needed.

Typing, keyboard shortcuts, drags, double-clicks, right-clicks and OCR clicks always require desktop approval. Leave **Skip review for ordinary clicks** off to review ordinary clicks too. For OCR clicks the app checks for a unique match again after moving the pointer. A missing, duplicated or displaced label can cancel the click. These checks can still miss a screen change.

## Local shortcuts and speech

**Local shortcuts** is enabled by default for desktop control. In local mode or with a non-Realtime model selected, exact single commands such as `scroll down`, `new tab` and `mark 500,500` run locally without a model request. With local OCR enabled, explicit quoted labels such as `circle "Save note"` can also run locally. Review rules and **Guide only** still apply.

Try placing the pointer over a scrollable page inside the selection. Submit `scroll down` with Enter, then send `a little more` as the next command within **15 seconds**. It scrolls a shorter distance in the same direction. Turn off **Settings → Local shortcuts** to disable this matching and follow-up. With a model enabled, unmatched requests may be sent to the provider. Choose **Local commands** to keep tasks offline.

**Voice is optional.** Return to **Practice canvas** in the desktop app and select **Settings → Download speech pack**. The installer downloads and verifies the [English and Mandarin speech model](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) (about 134 MB). It needs `curl` and `tar` with bzip2 support. Press the microphone to listen. **Stop** cancels the task. Press the waveform separately to end listening.

Muting local speech discards the current audio stream. The recognizer stays in memory for up to 45 seconds to speed up the next start.

**Settings → Pointer speed** also affects local speech. **Fast** uses a 320 ms trailing silence threshold. **Normal** and **Slow** use 550 ms. If a pause splits a sentence, switch back to **Normal**. These thresholds describe how the app detects the end of speech. Actual response time also depends on decoding, the chosen model and actions. [Performance checks and limits](docs/performance.md)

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

## Watch two desktop workflows from v0.2.0

[![Open Skydive reads four quotes, fills in a decision log in another window and saves a draft](docs/media/quotes.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)

**[Compare four suppliers and save a draft · MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)**

Which supplier can deliver eight kits within two business days for at most USD 400 including shipping? The cheapest offer misses the deadline. Local OCR reads the table. DeepSeek Flash uses the text and positions to fill a decision log in a second window. The draft selects **Cedar at USD 387** (8 × 45 + 27 shipping). This run took 19.92 seconds including approval time, with 8 actions, 8 model requests and 11,708 provider-reported tokens.

[![A spoken command selects the morning slot. A takeover interrupts the first save and a new instruction moves the workshop to the evening.](docs/media/agenda.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)

**[Interrupt a save and change the time · MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)**

Local speech recognition hears a synthetic voice say “Click morning slot”. A typed command adds the title. While **Save agenda** awaits approval, a mouse click interrupts the task. A new command selects the evening slot and saves *Practical Color Theory*. This run uses local commands and OCR throughout.

Both recordings use synthetic data and real mouse and keyboard events on an isolated Linux X11 display. The [recording script](tools/demo-workflow.mjs) enters the prompts, approves actions, triggers the takeover and checks the saved drafts. It verifies that the interrupted save wrote nothing. These are successful runs. OCR can miss cells and models can miscalculate totals. [Reproduce the checks](docs/testing.md)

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

The [installer builder](tools/build-installers.mjs) takes a target and an official Electron ZIP matching [package.json](package.json). Run the appropriate command from the checkout with the ZIP in the current directory. It checks the pinned checksum and writes installers and SHA-256 files to `out/`.

| Build host | Command |
| --- | --- |
| macOS with `codesign`, `pkgbuild` and `hdiutil` | `npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip` |
| Linux with `unzip` and NSIS (`makensis`) | `npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip` |
| Linux x64 with `unzip` and `dpkg-deb` | `npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip` |
| Linux x64 portable archive | `npm run package:linux` |

Cross-builds need the target's Koffi and Sherpa ONNX packages at the versions in the lockfile. Set `SKYDIVE_NATIVE_MODULES` to the directory containing those packages. Add `--check` after the ZIP to validate installer inputs without building. [Packaging details](docs/packaging.md)

The [session controller](src/session.mjs) rejects stale approvals and limits model tasks to 12 planning rounds and 36 actions. The [action protocol](src/actions.mjs) validates model output. Linux X11 has been tested on an isolated display. Treat macOS and Windows desktop control as experimental until verified on real systems.

<details>
<summary><b>Earlier recordings and measurements</b></summary>

[Voice and canvas](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [Desktop control](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4) · [OCR guide](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/ocr-guide.mp4) · [v0.1.0 timing method and trials](docs/benchmark.md)

[![Open Skydive changing a mountain poster by voice, editing its title and circling Favorite](docs/media/canvas.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4)

[![An X11 pointer focuses a note, enters text, marks Save and yields to human movement](docs/media/desktop.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4)

[![OCR locates Save note](docs/media/guide.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/ocr-guide.mp4)

![Guide mode circling the Save note button in a separate window](docs/media/vision.jpg)

</details>

Open Skydive is an independent implementation inspired by [OpenAI Skydive](https://openai.com/index/meet-skydive/). It has no affiliation with OpenAI. We used [REA](https://github.com/morluto/rea) to inspect public artifacts. [Evidence and limits](docs/observations.md)
