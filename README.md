<div align="center">

# Open Skydive

**Talk to your desktop. Point things out. Take over mid-action.**

[**Watch the recording ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [**Downloads**](https://github.com/Valen-Team/open-skydive/releases/tag/v0.1.0) · [**简体中文**](README.zh-CN.md)

[![Open Skydive changing a mountain poster by voice, editing its title and circling Favorite](docs/media/canvas.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4)

<sub>Recorded in the desktop app. A synthetic voice says “Change the color to sunset”. Local speech recognition handles the audio, then two typed commands edit the title and mark the button.</sub>

</div>

## Take a flight

Download the [offline canvas](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.html) and open it in your browser. Type **Use sunset then change title to Cloud Nine**. Try **Circle Favorite**. Everything runs in the browser on an editable poster. No account, API key, microphone or desktop access is required.

The desktop app adds voice, real mouse and keyboard control, and a transparent drawing layer. Move the mouse to interrupt. Type a correction to redirect the task. Press **Esc twice within one second** to leave desktop control.

| [Voice + canvas ↗](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) | [Desktop control ↗](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4) | [Offline HTML ↗](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.html) |
| :--- | :--- | :--- |
| Hear the command and see the result | Watch a click, typing, annotation and takeover | Download and open in a browser |

## Run the desktop app

Use Node.js 22.12+ and npm on a graphical desktop. A current Node 24 LTS installation is recommended.

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

Start in **Practice canvas**. To add local English and Mandarin speech recognition, run `npm run voice:install` once and restart. This downloads a checksum-verified 134 MB [sherpa-onnx model](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) with curl and tar. Press the microphone to listen and press the waveform to disconnect.

To run just the browser canvas from a checkout, use `npm run demo`. It needs only Node.js.

### Let it guide you first

Choose **Control desktop → Guide only** and enter `mark 500,500 Center`. Coordinates run from 0 to 1000 along each axis. Disable Guide only to try `move 300,450`, `click 300,450`, `scroll down` or `type Alpine journal` in a disposable document. Review the proposed target before approving a click or keystroke.

<div align="center">
<img src="docs/media/desktop.gif" width="740" alt="A real X11 pointer focuses a note, enters text, marks Save and yields to human movement">
<br>
<sub>Real X11 events on a private test display. This recording uses local coordinate commands.</sub>
</div>

## Choose what the model receives

Local commands are the default. Copy [`.env.example`](.env.example) to `.env`, configure only the provider you want, restart and open **Settings** to enable a model. Keep keys on your machine.

| Path | Input sent off device | Best fit |
| --- | --- | --- |
| Local | Nothing | Known gestures, canvas commands, local dictation |
| DeepSeek Flash | Instructions, history and text boxes from local OCR or canvas controls | Labeled controls |
| Vision via Responses | Instructions, history and a screenshot per decision | Icons and visual layouts |
| Public Realtime API | Sampled images, instructions and live audio while listening | Experimental multimodal steering |

For a proxy, set `BASE_URL` and `AUTH_TOKEN`. The default proxy model is `deepseek-v4.1-flash`. Desktop text recognition requires Tesseract on PATH with English data. To read Chinese labels, install the Simplified Chinese language pack and set `SKYDIVE_OCR_LANG=eng+chi_sim`. The practice canvas supplies controls directly. To send pixels instead, select a supported vision model with `SKYDIVE_MODEL`, for example `gpt-6-luna` on a compatible provider. Direct OpenAI access uses `OPENAI_API_KEY`.

**Privacy matters.** OCR text can contain private information. Screen sharing covers the primary display. Use HTTPS and a trusted provider. Remote calls may be retained or billed by that provider. Stop cancels work. The waveform ends microphone capture separately. Use a test account and avoid sensitive windows. On X11, text entry temporarily uses the clipboard and restores plain text when possible.

### How fast?

On a [fixed note window](tests/note.jpg), the text route produced a valid click in **594 ms** median, including OCR, with **5/5** hits. The vision route took **2.33 s** median over **4/5** hits, with one timeout. This is time to a proposed action for one text button. Both the provider and the representation differ. [See every trial and reproduce the measurement →](docs/benchmark.md)

<details>
<summary><b>See the vision model locate a button</b></summary>

![Guide mode drawing a red ellipse around the Save note button in a separate window](docs/media/vision.jpg)

A vision request returned coordinates for the button. The test checked that the center of the annotation fell inside its bounds.
</details>

## How it works

The [session controller](src/session.mjs) cancels stale requests and rejects old approvals. A [small action protocol](src/actions.mjs) validates model output. A platform driver moves the pointer, sends input or draws an overlay. A fresh observation lets the model check its work. The application caps task length and stops repeated actions.

| Surface | Status in v0.1.0 |
| --- | --- |
| Browser practice canvas | Tested in Chromium at desktop and mobile sizes, English and Chinese |
| Linux X11 | Tested on an isolated display with XTest, including voice input from a WAV fixture, real model calls and takeover |
| macOS | Experimental CoreGraphics adapter. Requires Accessibility, Screen Recording for model control, and microphone permission for voice. Hardware validation pending |
| Realtime | Protocol and cancellation covered by simulated events. Live endpoint unverified |
| Windows and Wayland | Practice canvas only |

Run `npm test` for unit tests, `npm run build:demo` for the standalone page and `npm run test:desktop` on a graphical desktop. For browser tests, first run `npx playwright-core install chromium`, then `npm run test:ui`. The X11 integration test requires xdotool and a private Xvfb display. [Testing details](docs/testing.md).

Open Skydive is an independent implementation inspired by [OpenAI Skydive](https://openai.com/index/meet-skydive/). It has no affiliation with OpenAI. We used [REA](https://github.com/morluto/rea) to inspect public artifacts. [Read the evidence and limits](docs/observations.md). The original model and inference infrastructure remain proprietary.
