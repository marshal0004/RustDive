<div align="center">

# Open Skydive

**Control your desktop by voice or text. Choose what the model sees and take over mid-task.**

[**Compare quotes ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4) · [**Change an agenda ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4) · [**Downloads**](https://github.com/Valen-Team/open-skydive/releases/tag/v0.2.0) · [**简体中文**](README.zh-CN.md)

[![Open Skydive reads four quotes, fills in a decision log in another window and saves a draft](docs/media/quotes.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)

</div>

## Two desktop workflows in v0.2.0

**[Compare four suppliers and save a draft · Full MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)**

Which supplier can deliver eight kits within two business days for at most USD 400 including shipping? The cheapest offer misses the deadline. Open Skydive reads the table with local OCR and sends the text and positions to DeepSeek Flash. It fills in the decision log in a second window and saves a draft for **Cedar at USD 387** (8 × 45 + 27 shipping).

The recorded run took 19.92 seconds including approval time. Its report shows 8 actions, 8 model requests and 11,708 provider-reported tokens.

**[Interrupt a save and change the time · Full MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)**

[![A spoken command selects the morning slot. A takeover interrupts the first save and a new instruction moves the workshop to the evening.](docs/media/agenda.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)

Local speech recognition hears “Click morning slot” from a synthetic voice. A typed command adds the title. While **Save agenda** awaits approval, a mouse click interrupts the task. A new command selects the evening slot and saves *Practical Color Theory*. This run uses local commands and OCR throughout.

Both recordings show the desktop app driving test windows with real mouse and keyboard events on an isolated X11 display. The data is synthetic. The [recording script](tools/demo-workflow.mjs) enters the prompts, clicks **Approve** and triggers the takeover. It independently recomputes the winning quote, checks the form before approving Save, reads the saved drafts and checks that the interrupted save wrote nothing. These recordings show successful runs. Other attempts can fail if OCR misses a cell or the model miscalculates a total. [See how to repeat the checks](docs/testing.md).

## Try it

| Download | First steps |
| --- | --- |
| [Offline practice canvas · HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/open-skydive.html) | Open the file in a browser. Type `Use sunset then change title to Cloud Nine`, then `Circle Favorite`. Only the editable poster changes. No account, API key, microphone or desktop access required. |
| [Linux x64 · tar.gz](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/open-skydive-linux-x64.tar.gz) · [SHA-256](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/open-skydive-linux-x64.tar.gz.sha256) | The archive is **unsigned**. [Check the download, extract and launch](docs/packaging.md) as your regular desktop user. Electron is included. Desktop control requires X11. |

### Run from source

Use Node.js 22.12+ and npm on a graphical desktop. We recommend Node 24 LTS.

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

Start in **Practice canvas**. For local English and Mandarin speech, run `npm run voice:install` from source or `./install-voice` in the extracted Linux folder, then restart. The installer downloads and verifies a 134 MB [sherpa-onnx model](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models). Press the microphone to listen and the waveform to disconnect.

To run just the browser canvas from a checkout, use `npm run demo`. It needs only Node.js.

## Try a desktop command

1. Open a disposable document. Choose **Control desktop → Select area** and drag around the part of the primary display you need. Enable **Guide only** and try `mark 500,500 Center`. Coordinates run from 0 to 1000 along each axis of the selection.
2. To find controls by name, install Tesseract with English data on your PATH and enable **Find labels with local OCR** under **Local commands**. Try `circle "Save note"` with that label visible. For Chinese labels, install Simplified Chinese data too and set `SKYDIVE_OCR_LANG=eng+chi_sim`.
3. Turn off **Guide only** to try `click "Save note"`. Check the highlighted target before approving. For a sequence, try `click "Enter title" then type "Practical Color Theory"` in a form with that placeholder.
4. Move the mouse during execution to pause. While a review is open, click outside the control bar to take over. Type a correction or choose **Resume**. Press **Esc twice within one second** to leave desktop control.

**Check keyboard focus.** The selection limits the screen area used for OCR and model images, plus pointer targets. Keyboard input goes to the focused window, which can be outside the selection. Typing, shortcuts, drags, double-clicks and right-clicks always require approval on the desktop. Leave **Skip review for ordinary clicks** off unless you accept the risk of an accidental submission or deletion.

**OCR clicks always require approval.** Both local commands and DeepSeek clicks need a unique matching label. After the pointer settles, Open Skydive reads the label again. It cancels the click if the label disappears, becomes ambiguous or moves beyond a small tolerance. This check cannot catch every screen change. Stopping cannot undo input already delivered.

## Choose what the model receives

Local commands are the default. For a remote model, copy [`.env.example`](.env.example) to `.env` in the checkout or use the [Linux launch environment](docs/packaging.md). Restart and open **Controls**. Check the destination and data shown before enabling a model.

| Mode | What leaves the app | Useful for |
| --- | --- | --- |
| Local commands | No model request. Speech and optional OCR run locally. | Known gestures, labels and command sequences |
| DeepSeek Flash | Instructions, recent history and text with positions from local OCR or canvas controls | Labeled fields and tables |
| Vision via Responses | Instructions, recent history and a screenshot per decision | Icons and visual layouts |
| OpenAI Realtime | Instructions, sampled screen images during tasks and while listening, plus microphone audio while enabled | Experimental voice steering |

For a compatible proxy, set `BASE_URL` and `AUTH_TOKEN`. Only `deepseek-v4.1-flash`, the proxy default, uses the text route. Other model IDs use Responses with screenshots. For direct OpenAI access use `OPENAI_API_KEY`. Realtime connects directly to OpenAI.

Set `SKYDIVE_MODEL` and optionally `SKYDIVE_ALTERNATE_MODEL` for two models on the same endpoint with the same credential. After restarting once, switch between them in **Controls**. A failed text request never switches to a screenshot model automatically.

**Privacy.** OCR text can include private information. Without a selection, desktop capture covers the primary display. Use a trusted HTTPS provider and a test account. Providers may retain or bill requests. **Stop** cancels work. Press the waveform separately to end microphone capture. X11 text entry temporarily uses the clipboard and restores plain text when possible.

**Inspect a run.** Expand the task summary to see elapsed time, action counts and time spent observing, reviewing, pausing and acting. Where available, it shows provider-reported input and output tokens and flags incomplete counts. The [in-memory report](src/activity.mjs) stores timings, action types and usage counts. Recent conversation history is separate. Choose **Forget history** to clear it.

## Platform support and testing

| Surface | Status |
| --- | --- |
| Browser practice canvas | Tested in Chromium at desktop and mobile sizes, in English and Chinese |
| Linux X11 | Tested on an isolated display with XTest, synthetic speech, real model calls and takeover |
| macOS | Experimental CoreGraphics adapter. Grant Accessibility for input, Screen Recording for desktop capture and microphone access for voice. Hardware validation pending |
| Realtime | Protocol and cancellation covered by simulated events. Live endpoint unverified |
| Windows and Wayland | Practice canvas only |

The [session controller](src/session.mjs) cancels stale requests and rejects old approvals. The [action protocol](src/actions.mjs) validates model output before the platform driver acts. Model tasks stop at 12 planning rounds or 36 actions, with additional checks for repeated actions.

Run `npm test` for unit tests, `npm run build:demo` for the standalone page and `npm run test:desktop` on a graphical desktop. For browser tests, first run `npx playwright-core install chromium`, then `npm run test:ui`. The X11 integration test needs xdotool and a private Xvfb display. [Testing details](docs/testing.md) · [Build the Linux archive](docs/packaging.md)

<details>
<summary><b>v0.1.0 recordings, offline canvas and timing results</b></summary>

[Voice and canvas · MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [Desktop control · MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4) · [Offline HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.html) · [v0.1.0 downloads](https://github.com/Valen-Team/open-skydive/releases/tag/v0.1.0)

[![Open Skydive changing a mountain poster by voice, editing its title and circling Favorite](docs/media/canvas.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4)

A synthetic voice says “Change the color to sunset”. Local speech recognition handles the audio, then two typed commands edit the title and mark the button.

[![A real X11 pointer focuses a note, enters text, marks Save and yields to human movement](docs/media/desktop.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4)

The desktop recording uses local coordinate commands and real X11 events on a private test display.

**v0.1.0 timing check.** On a [fixed note window](tests/note.jpg), the text route proposed a valid click in **594 ms** median including OCR, with **5/5** hits. The vision route took **2.33 s** median over **4/5** hits, with one timeout. The timer stopped at a proposed action for one text button. The two routes used different models and input formats. [See every trial and the measurement method](docs/benchmark.md).

[![OCR locates Save note](docs/media/guide.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/ocr-guide.mp4)

![Guide mode drawing a red ellipse around the Save note button in a separate window](docs/media/vision.jpg)

A vision request returned coordinates for the button. The test checked that the center of the annotation fell inside its bounds.

</details>

Open Skydive is an independent implementation inspired by [OpenAI Skydive](https://openai.com/index/meet-skydive/). It has no affiliation with OpenAI. We used [REA](https://github.com/morluto/rea) to inspect public artifacts. [Read the evidence and limits](docs/observations.md). The original model and inference infrastructure remain proprietary.
