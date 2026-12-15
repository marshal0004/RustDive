<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="390" alt="Open Skydive">
  </picture>
</p>

<p align="center"><strong>Open-source, cross-platform alternative to OpenAI Skydive.</strong><br>Control and annotate your desktop by voice or text on macOS, Windows and Linux — with offline shortcuts, bilingual local speech, visual guidance and click approval.</p>

<p align="center">
  <a href="https://valen-team.github.io/open-skydive/demo/"><img src="https://img.shields.io/badge/Online_Demo-Try_in_Browser-00866F?style=flat&amp;labelColor=1E232C" alt="Try online in your browser"></a>
  <a href="https://github.com/Valen-Team/open-skydive/releases"><img src="https://img.shields.io/github/v/release/Valen-Team/open-skydive?style=flat&amp;color=3964FE&amp;labelColor=1E232C" alt="Latest release"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-3964FE?style=flat&amp;labelColor=1E232C" alt="macOS, Windows and Linux"></a>
  <a href="#privacy"><img src="https://img.shields.io/badge/Models-DeepSeek%20%7C%20Gemini%20Live%20%7C%20OpenAI%20%7C%20Offline-3964FE?style=flat&amp;labelColor=1E232C" alt="Supported models"></a>
  <a href="#local"><img src="https://img.shields.io/badge/Local_ASR-English_%26_Chinese-00866F?style=flat&amp;labelColor=1E232C" alt="Local English and Chinese speech recognition"></a>
  <a href="https://discord.gg/TcVX8ks7bw"><img src="https://img.shields.io/badge/Discord-Valen_Team-3964FE?style=flat&amp;logo=discord&amp;logoColor=white&amp;labelColor=1E232C" alt="Discord"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="License: Apache 2.0"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a><br>
  <a href="https://valen-team.github.io/open-skydive/demo/">Try online</a> · <a href="https://valen-team.github.io/open-skydive/">Documentation</a> · <a href="#why-open-skydive">Comparison</a> · <a href="#first-run">Quick start</a> · <a href="#workflows">Demos</a> · <a href="#download">Downloads</a> · <a href="#privacy">Models &amp; Privacy</a> · <a href="#build">Build</a>
</p>

<p align="center">
  More from Valen Team: <a href="https://github.com/Valen-Team/Valen">Valen-Decision</a>, multimodal System One decision models · <a href="https://github.com/Valen-Team/Roller">Roller</a>, agent trajectory collection across models and Harnesses
</p>

<p align="center">
  <a href="docs/moon-beat/moon-beat.mp4?raw=true"><img src="docs/moon-beat/preview.gif" width="720" alt="Switch on Rave by voice, edit a poster in Excalidraw and select three seats together"></a>
  <br><strong>MOON BEAT · Voice-control a synth, edit an Excalidraw poster, and change three seats together</strong>
  <br><a href="docs/moon-beat/moon-beat.mp4?raw=true">▶ Watch with sound (35 s)</a> &nbsp;·&nbsp; Full-speed clips: <a href="docs/moon-beat/music.mp4?raw=true">Voice controls</a> · <a href="docs/moon-beat/editor.mp4?raw=true">Poster edit</a> · <a href="docs/moon-beat/seats.mp4?raw=true">Seat change</a> &nbsp;·&nbsp; <a href="docs/moon-beat/README.md">Reproduce samples</a>
</p>

<a id="why-open-skydive"></a>

## Why Open Skydive

- **Cross-platform, open source, no subscription wall.** Runs on macOS, Windows and Linux under Apache 2.0 — no ChatGPT Pro plan or regional restrictions required.
- **Bring your own model — or run offline.** Common desktop shortcuts (`scroll down`, `find on page`, `next tab`, `circle "Save"`) run locally with zero model calls. Connect **DeepSeek Vision / Flash**, **Gemini Live**, **OpenAI Realtime**, or any OpenAI-compatible endpoint when you want full visual planning.
- **Built-in bilingual offline speech & OCR.** Optional local English and Mandarin speech recognition via [Sherpa-ONNX](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) (~134 MB) and local Tesseract OCR label targeting.
- **Guide-only annotation mode.** Draw circles, arrows, rectangles and labels directly over your desktop without clicking anything — useful for teaching, walkthroughs and dry runs.
- **Interruptible human-in-the-loop control.** Review highlighted targets before clicks, drags or keystrokes land. Move your pointer at any moment to take over, or press `Esc` twice within one second to exit desktop control.

| Capability | OpenAI Skydive | Open Skydive |
| --- | --- | --- |
| Open source & license | Proprietary | **Apache 2.0** |
| Platforms | macOS only | **macOS, Windows, Linux (X11)** |
| Access & availability | ChatGPT Pro / Business Premium; region-gated | **Free, self-hosted, works anywhere** |
| Model providers | OpenAI only | **DeepSeek, Gemini Live, OpenAI, any compatible API, or offline** |
| Local shortcuts & OCR | Cloud-dependent | **On-device shortcuts + local Tesseract OCR (0 model calls)** |
| Offline speech recognition | Cloud streaming | **Local English & Mandarin (Sherpa-ONNX) or Realtime audio** |
| Visual guide-only mode | Yes | **Yes (click-through overlay, actuation blocked)** |
| Pre-click approval & instant takeover | Interruption / takeover | **Per-action visual review + pointer takeover + `Esc ×2` exit** |

## How it works

```mermaid
flowchart LR
    I["Voice (Sherpa-ONNX / Realtime)<br/>or Text command"] --> R{"Exact shortcut<br/>or quoted OCR?"}
    R -->|"Yes (offline)"| G["Visual Overlay &<br/>Approval Gate"]
    R -->|"No"| P["Model Planner<br/>DeepSeek · Gemini Live · OpenAI"]
    S["Selected screen area<br/>+ optional local OCR"] --> P
    P --> G
    G -->|"Guide only"| O["Draw circles, arrows & labels<br/>(no clicks)"]
    G -->|"Approved action"| E["Desktop Executor<br/>macOS · Windows · X11"]
    U["You: move pointer or Esc ×2"] -.->|"Instant takeover / stop"| E
```

<a id="first-run"></a>

## Quick start

### Option A — Run the latest `0.4.0` preview from source (recommended)

Requires Node.js 22.12+ and npm on a graphical desktop:

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

Optional: run `npm run voice:install` to download the local English + Mandarin speech pack (~134 MB), or `npm run demo` to launch the browser practice canvas locally.

### Option B — Try the zero-setup browser canvas (one click)

Open the **[online interactive canvas](https://valen-team.github.io/open-skydive/demo/)** directly in your browser (or download [`docs/open-skydive.html`](docs/open-skydive.html) for offline use) and click **Run demo**. Watch it switch the poster to sunset, rename the title to *Golden Hour*, and circle Favorite — no download, account, API key or desktop permission needed.

### Option C — Download `v0.3.0` desktop installers

Ready-to-run installers for macOS, Windows and Linux are listed under [Downloads](#download).

### First three things to try

1. **Annotate without clicking.** Choose **Annotate desktop**, select part of your primary display, and confirm **Guide only**. Try `mark 500,500 Center` to circle the middle of the selection.
2. **Control a browser with approval.** Open the [sample field guide](docs/field-guide.html) in your browser, choose **Control desktop** with **Local commands**, turn off **Guide only**, and try `find then type "Sunset Ridge"`. Review the shortcut and text separately before approving. Enable **Find labels with local OCR** (requires Tesseract) to run `circle "17:40"` locally.
3. **Take over at any time.** Move your pointer during execution or click outside the bar during review to take control. Press **Esc twice within one second** to exit desktop control.

<a id="workflows"></a>

## Desktop demos

<p align="center">
  <a href="docs/media/chromium-search.mp4"><img src="assets/chromium-search.gif" width="920" alt="Find “Sunset Ridge” in Chromium and circle the 17:40 meeting time"></a>
  <br><strong>Find “Sunset Ridge” in Chromium and circle the 17:40 meeting time</strong>
  <br><a href="docs/media/chromium-search.mp4">▶ Watch at 1× (10 s)</a> &nbsp;·&nbsp; Local commands · Two approvals · Zero model calls
</p>

<table>
  <tr>
    <td width="50%" valign="top"><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-en.mp4"><img src="docs/media/quotes-en.gif" width="440" alt="Compare quotes across windows"></a><br><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-en.mp4"><strong>▶ Compare quotes across windows (25 s)</strong></a><br>Check four suppliers against a two-day deadline and a $400 limit using local OCR + DeepSeek, then draft eight Cedar kits ($45 each + $27 delivery).</td>
    <td width="50%" valign="top"><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-en.mp4"><img src="docs/media/workshop-en.gif" width="440" alt="Change a booking before saving"></a><br><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-en.mp4"><strong>▶ Interrupt and change a booking (26 s)</strong></a><br>Voice selects the morning workshop. Six more people join mid-flow — the operator interrupts the save and switches to the 30-seat evening session.</td>
  </tr>
</table>

Recordings use sample pages on an isolated Linux X11 desktop (table previews play at 2×; click either for full speed).
[Browser recorder](tools/demo-native.mjs) · [Full quote desktop](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-full.mp4) · [Full booking desktop](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-full.mp4) · [Verification](docs/testing.md)

<a id="download"></a>

## Downloads

The source tree and practice canvas preview **0.4.0** (adding **Run demo**, **Gemini Live** and **DeepSeek Vision**). Prebuilt installers below are for **v0.3.0**; [run from source](#first-run) for the latest `0.4.0` preview.

| Platform | v0.3.0 Installer | Notes |
| --- | --- | --- |
| macOS · Apple silicon | [DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.dmg) · [PKG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.pkg) | Drag into Applications or run the PKG. Ad hoc signature (no Apple notarization). |
| Windows · x64 | [EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-windows-x64.exe) | Per-user installer. Unsigned. Archive and simulated input checked. |
| Linux · x64 | [Debian / Ubuntu (.deb)](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive_0.3.0_amd64.deb) · [Portable (.tar.gz)](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive-linux-x64.tar.gz) | Use X11 for desktop control. On Wayland, use the practice canvas. |

[SHA-256 checksums](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/SHA256SUMS.txt) · [Installation, permissions & verification](docs/packaging.md) · [All releases](https://github.com/Valen-Team/open-skydive/releases)

<a id="local"></a>

## Local performance

| Scenario | Change | Measured result (Linux X11) |
| --- | --- | --- |
| Fast clicks | Shorter X11 single-click timing with pointer checks intact | Median approval-to-click **59.1 → 25.9 ms**, 12/12 hits in both runs |
| Unchanged screens | Recapture and reuse OCR only on exact frame match | **278.7 ms** fresh OCR vs **0.09 ms** reuse (excluding capture) |
| Everyday requests | `could you scroll down please?`, `find on page`, `next tab` | Executed locally with **0 model calls**; keys still require approval |

Click measurements cover dispatch after approval (excluding speech, model latency and human review). [Data and reproduction steps](docs/performance.md)

<details>
<summary><b>Local shortcuts, bilingual speech and pointer speed</b></summary>

**Local shortcuts** is enabled by default for desktop control. In local mode or with a non-Realtime model selected, exact single commands such as `scroll down`, `new tab` and `mark 500,500` run locally without a model request. With local OCR enabled, explicit quoted labels such as `circle "Save note"` also run locally. Review rules and **Guide only** still apply.

Place the pointer over a scrollable page inside the selection, submit `scroll down` with Enter, then send `a little more` within **15 seconds** to scroll a shorter distance in the same direction. Toggle **Settings → Local shortcuts** to disable this matching and follow-up. Choose **Local commands** to keep tasks completely offline.

**Voice is optional.** In **Practice canvas**, select **Settings → Download speech pack** (or run `npm run voice:install`) to download and verify the [English and Mandarin Sherpa-ONNX model](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) (~134 MB; requires `curl` and `tar` with bzip2). Press the microphone to listen, **Stop** to cancel a task, and the waveform button to stop listening. The recognizer stays warm in memory for up to 45 seconds after muting.

**Settings → Pointer speed** also tunes local speech endpointing: **Fast** uses a 320 ms trailing silence threshold; **Normal** and **Slow** use 550 ms. [Performance checks and limits](docs/performance.md)

</details>

<details>
<summary><b>Walkthrough: select an area, target by OCR and approve a click</b></summary>

1. **Mark a real window.** Open a test document, choose **Control desktop → Select area**, and drag around part of your primary display. Keep **Local commands**, turn on **Guide only**, and try `mark 500,500` (each axis runs 0–1000 within your selection).
2. **Find a label locally.** Enable **Find labels with local OCR** (requires Tesseract on `PATH` with English data; for Chinese, install Simplified Chinese data and set `SKYDIVE_OCR_LANG=eng+chi_sim`) and try `circle "Save note"`.
3. **Approve a click or sequence.** Turn off **Guide only** and try `click "Save note"`, or chain commands like `click "Enter title" then type "Practical Color Theory"`. Verify the highlighted target before pressing **Approve**.

**Permissions & focus.** Selection bounds screenshots, OCR and pointer targets; keyboard input goes to the focused window. On macOS, grant Accessibility for input, Screen Recording for capture and Microphone only when using speech. Typing, shortcuts, drags, double-clicks, right-clicks and OCR clicks always require approval, and OCR clicks re-verify a unique label match after moving the pointer.

</details>

<a id="privacy"></a>

## Connect a model & privacy table

1. Click **Connect model** in the desktop app. **Gemini Live** and **DeepSeek Vision** each take just their API key; OpenAI and compatible endpoints accept a model ID and base URL.
2. Connections default to session-only (cleared on quit). Enable **Remember with system encryption** to persist via OS Keychain / credential storage.
3. Choose the active provider under **Mode**. A failed text/OCR request never falls back to a screenshot model automatically.

| Mode | Data sent to the provider |
| --- | --- |
| Local commands | None. Optional OCR and local speech run entirely on device. |
| Gemini Live (experimental) | Task context and screen frames sent to Google. With mic on, local VAD sends detected speech and brief surrounding audio. Desktop clicks require approval. |
| DeepSeek Vision (`deepseek-flash`) | Screenshots, instructions and recent actions sent to DeepSeek. Speech is transcribed locally. |
| DeepSeek Flash (`deepseek-v4.1-flash`) | Instructions, recent history and text + positions from local OCR (requires Tesseract on desktop). |
| Other model IDs via Responses | Instructions, recent history and one screenshot per decision. |
| OpenAI Realtime | Instructions and live audio stream when mic is active; screen frames sampled during speech or active tasks and paused while awaiting approval. |

Expand the task summary to inspect elapsed time, action counts and token usage ([in-memory report](src/activity.mjs)). **Forget history** clears recent conversation history; **Clear connection** removes saved credentials.

<a id="build"></a>

## Build, test and package

```sh
npm run demo         # Launch the browser practice canvas
npm run build:demo   # Build the standalone HTML canvas
npm run voice:install # Download the bilingual Sherpa-ONNX speech pack
npm test             # Run unit tests
```

Run `npm run test:desktop` on a graphical desktop, or `npx playwright-core install chromium && npm run test:ui` for browser UI tests. Use a **private Xvfb display** for `npm run test:x11` and `npm run benchmark:x11` because they emit real input. Environment variables are documented in [`.env.example`](.env.example). [Testing guide](docs/testing.md) · [Benchmarks](docs/performance.md)

<details>
<summary><b>Build platform installers</b></summary>

The [installer builder](tools/build-installers.mjs) takes a target and the official Electron ZIP matching [package.json](package.json), checks its pinned SHA-256, and writes installers + checksums to `out/`:

| Build host | Command |
| --- | --- |
| macOS (`codesign`, `pkgbuild`, `hdiutil`) | `npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip` |
| Linux (`unzip`, NSIS `makensis`) | `npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip` |
| Linux x64 (`unzip`, `dpkg-deb`) | `npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip` |
| Linux x64 portable archive | `npm run package:linux` |

Cross-builds need target Koffi and Sherpa-ONNX native modules via `SKYDIVE_NATIVE_MODULES`. Append `--check` to validate inputs without building. [Packaging guide](docs/packaging.md)

The [session controller](src/session.mjs) rejects stale approvals and bounds model tasks to 12 planning rounds and 36 actions; the [action protocol](src/actions.mjs) validates every model output.

</details>

[Earlier demos (v0.2.0)](https://github.com/Valen-Team/open-skydive/releases/tag/v0.2.0) · [Original benchmark](docs/benchmark.md)

## Contributing & License

Open Skydive is released under the [Apache License 2.0](LICENSE). Issues, pull requests and feedback are welcome — join the [Valen Team Discord](https://discord.gg/TcVX8ks7bw) or open an issue to share platform reports and feature ideas.

## More from Valen Team

Open Skydive is developed by [Valen Team](https://github.com/Valen-Team), working on fast decision models, recursive self-improvement (RSI) and agents.

- **[Valen-Decision](https://github.com/Valen-Team/Valen)** ([arXiv:2612.19976](https://arxiv.org/abs/2612.19976) · [HF Paper](https://huggingface.co/papers/2612.19976) · [Docs](https://valen-team.github.io/docs/)): multimodal System One decision models (0.8B to 27B) returning structured probabilities and bounding boxes in one forward pass.
- **[Roller](https://github.com/Valen-Team/Roller)** ([arXiv:2611.40591](https://arxiv.org/abs/2611.40591) · [HF Paper](https://huggingface.co/papers/2611.40591) · [Docs](https://valen-team.github.io/roller/)): reproducible agent trajectory collection, benchmark grading and SFT export across models and Harnesses.

Open Skydive is an independent open-source implementation inspired by [OpenAI Skydive](https://openai.com/index/meet-skydive/), with no affiliation with OpenAI. Public artifacts were inspected with [REA](https://github.com/morluto/rea); see [Evidence and implementation choices](docs/observations.md).
