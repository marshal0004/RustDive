# Checking a build

Use Node 24 and run `npm ci` followed by `npx install-electron`. The desktop tests use a temporary application profile. The browser build is a single HTML document with no remote dependencies.

[CI](../.github/workflows/ci.yml) runs on pull requests targeting `main` and pushes to `main`. It installs the locked dependencies with package scripts disabled, runs `npm test`, checks the three generated HTML files against Git and runs the browser checks in Chrome. No API keys, speech packs or desktop permissions are required.

| Command | Coverage |
| --- | --- |
| `npm test` | Validation, cancellation, replay protection, provider isolation, OCR and Realtime events |
| `npm run build:demo` | Rebuilds the standalone HTML under out/. Add `-- --docs` to refresh the three README downloads. |
| `npx playwright-core install chromium` and `npm run test:ui` | English and Chinese, desktop and narrow screens, guide mode and takeover |
| `npm run test:moon` | Switch languages, apply all three poster edits with one command, reset the scene, change seats and check music and session isolation. |
| `SKYDIVE_POSTER_WAV=/path/to/poster.wav npm run test:moon` | With the local pack installed, play a 16 kHz mono WAV through a virtual microphone. Start with 1.25 seconds of silence, say “把海报底色换成奶油黄，日期改到八月二十四日，把贴纸贴到唱片上”, then leave 3 seconds of silence. Check the resulting date, sticker and color. |
| `npm run test:desktop` | Electron practice canvas and annotation layer |
| `npm run test:dual-brain` | Electron practice canvas with local Planner and Valen fixtures. Exercises partial completion, early completion, timeout, takeover and opt-in. Set `SKYDIVE_SCREENSHOTS` to an existing directory to capture the demo. |
| `npm run test:setup` | Session-only connection, invalid URL rejection, mode selection, key isolation and clearing |
| `npm run benchmark:x11` | [Approval to click](performance.md) on a private 1440 × 900 Xvfb display |
| `npm run benchmark:speech -- FILE.wav` | Compare speech endpoints for the same PCM |
| `SKYDIVE_TEST_WAV=/path/to/command.wav npm run test:desktop` | Add a simulated microphone after installing the voice pack. Use a mono WAV saying “Change the color to sunset” followed by at least two seconds of silence. |
| `SKYDIVE_TEST_MODEL=1 npm run test:desktop` | Add a billable model decision and verification using the canvas. |
| `SKYDIVE_TEST_MODEL=1 node tools/benchmark.mjs 5` | Run the two-provider [latency test](benchmark.md). |

The Mac UI checks use a temporary profile and the test Keychain flag. A separate unit test verifies zero Keychain probes on normal startup, on initial inspection of a locked record and when applying temporary settings. System Keychain persistence and real microphone capture require separate manual checks. The macOS tests use the practice canvas only.

For the native test, install Xvfb, xauth, xdotool, libXtst and a compositor. Use a dedicated empty display. Never run this against a person's desktop. It moves the actual pointer, writes into a test window and exercises the clipboard.

```sh
xvfb-run -a -s "-screen 0 1440x900x24" sh -c 'xcompmgr -n & SKYDIVE_PRIVATE_XVFB=$DISPLAY npm run test:x11'
```

Enabling `SKYDIVE_TEST_MODEL=1` for that test additionally sends the **entire virtual screen** or OCR labels from it to your configured provider. Use a private display containing only the test. It asks the model to mark Save note and verifies the annotation against the actual button. For optional screenshot output set `SKYDIVE_SCREENSHOTS` to an existing local directory outside the repository.

## Single-model voice replay

The Electron test uses a temporary profile, a synthetic microphone, and the practice canvas only. Install the local speech pack and use FFmpeg with Flite. Leading silence gives the decoder time to warm up. The default planner is a local HTTP fixture. The baseline keeps the same audio, UI, and Fast speed.

```sh
mkdir -p out
ffmpeg -f lavfi -i "flite=text='Click Sunset':voice=rms" -af 'adelay=5400:all=1,apad=pad_dur=5' -ar 16000 -ac 1 out/sunset.wav
npm run test:single-brain -- --audio out/sunset.wav --baseline
npm run test:single-brain -- --audio out/sunset.wav
```

The following optional runs use real services and may incur charges. Use a private configuration file. DeepSeek text needs a compatible base URL and token. DeepSeek Vision needs `DEEPSEEK_API_KEY` and sends screenshots directly to DeepSeek. Gemini needs `GEMINI_API_KEY` and receives audio and canvas frames. Repeat each command with `--baseline` to disable incremental planning.

```sh
npm run test:single-brain -- --audio out/sunset.wav --env .env --route text
npm run test:single-brain -- --audio out/sunset.wav --env .env --route vision
npm run test:single-brain -- --audio out/sunset.wav --env .env --route gemini
```

The test requires one click on Sunset, a changed theme and task completion. Use `fromLastVoiceMs.dispatch` for the first click instruction received by the renderer and `fromLastVoiceMs.click` for the DOM click. Both include endpoint detection. The test-only meter observes incoming 10 ms PCM packets in the main process and uses the last packet with RMS ≥ 0.01 as the origin. It aligns renderer and main clocks using the lowest round-trip sample before and after playback. It retains packet counts and timings only. This threshold is a proxy for speech ending on a quiet recording.

Compare `ms.click - ms.endpoint` separately for delay after endpoint detection. `ms.earlyRequest` is the UI notification before a speculative request. Only the fixture records receipt in `ms.fixtureReceived`. `requests` counts planner calls and excludes the Live media stream. To compare revisions, use the same meter and settings on both. The `--baseline` flag instead turns off incremental planning within the current build. See [replay results](performance.md#last-voiced-packet-to-first-action).

## Continuous voice on a private X11 desktop

This optional [Electron replay](../tools/benchmark-voice-desktop.mjs) sends **real pointer clicks** to a six-button test window. Use a non-root Linux account and a fresh, empty Xvfb display owned by that account. Install the X11 dependencies above and FFmpeg with Flite. Run `npm run voice:install` for DeepSeek Vision. Keep `DEEPSEEK_API_KEY` or `GEMINI_API_KEY` in a private `.env` outside version control.

**Both routes are billable.** DeepSeek receives images and text. Gemini Live receives images and synthetic audio. With `--prelocate`, opening the virtual microphone sends a screenshot of the entire test display before speech. The 5.8 seconds of leading silence allow prelocation to run. The WAV ends with nine seconds of silence.

```sh
mkdir -p out
ffmpeg -f lavfi -i "flite=text='Click Sunset then click Forest then click Inbox':voice=rms" \
  -af 'adelay=5800:all=1,apad=pad_dur=9' -ar 16000 -ac 1 out/steps.wav
xvfb-run -a -s "-screen 0 1440x900x24" sh -c '
  xcompmgr -n &
  SKYDIVE_PRIVATE_XVFB=$DISPLAY node tools/benchmark-voice-desktop.mjs \
    --route vision --env .env --audio out/steps.wav --layout 0 \
    --sequence Sunset,Forest,Inbox --continuous --prelocate'
```

Change `--route vision` to `--route gemini` for Gemini Live. Keep the WAV and layout fixed. Omit `--prelocate` to test continuous execution alone. Omit both switches to keep Fast and early planning but wait for the final command. Add `--baseline` to that last run to turn early planning off too.

The script simulates approval separately for each in-order, in-bounds proposal. Only the first two steps may receive approval before the endpoint. Require exit code zero and `completed: true`. Check `steps` for the actual targets, order and intervals, and `duplicateClicks` for repeats. A negative `fromLastVoiceMs.click` means the first trusted click arrived before the last voiced packet (RMS ≥ 0.01). Compare `reviewBeforeSpeechEnd` and `clickedBeforeSpeechEnd` to distinguish a proposal from an actual click. Timings include simulated approval and exclude human reaction time.

For a correction, generate “Click Sunset then click Search actually click Help” and pass `--sequence Sunset,Help`. For the longer request use “Click on the Sunset button then click on the Forest button then click on the Inbox button” and `--sequence Sunset,Forest,Inbox --layout 5`.

To reproduce the [single-click measurements](performance.md#desktop-measurements), replace the sequence argument with `--label Sunset` and the recording with “Click Sunset”. Repeat with Settings, Calendar, Search, Menu and Help. The six positions run from layout 0 through 5. Repeat those layouts with the list rotated left by one, three and four places for 24 trials per provider. Regenerate the WAV for the matching spoken label. Keep misses, timeouts and unapproved trials in the denominator.

For a negative control, append `--displace` to a single-label continuous run. The harness hides the button after validating its location and before accepting the review. The expected result is `blocked: true`, zero clicks and exit code zero. A blocked test has `completed: false` by design.

### Check local ASR alignment

Use the three-click WAV from the previous example with the installed speech pack. This offline check changes only the leading silence. It counts how often the recognizer returns all three target words in order, without printing a transcript. Run it on each revision with the same WAV and model.

```sh
node --input-type=module <<'JS'
import { execFileSync } from 'node:child_process'
import { Speech } from './desktop/speech.mjs'
const raw = execFileSync('ffmpeg', ['-loglevel','error','-i','out/steps.wav',
  '-ar','16000','-ac','1','-f','f32le','-'], { maxBuffer: 4000000 })
const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
const first = pcm.findIndex(x => Math.abs(x) > 0.01)
if (first < 6400) throw Error('Use the clip with leading silence')
let result, hits = 0
const asr = new Speech(process.env.SKYDIVE_ASR_DIR, (text, final) => {
  if (final) result = text
}, 'fast')
asr.setLookahead('continuous')
for (let i = 0; i < 16; i++) {
  asr.reset()
  result = ''
  for (let n = first - 16 * (240 + 10.5 * i); n < pcm.length && !result; n += 160)
    asr.push(pcm.slice(n, n + 160))
  if (/sunset.*forest.*inbox/i.test(result)) hits++
}
console.log({ hits, trials: 16 })
JS
```

## Gemini Live replay

This optional check sends a synthetic voice command and a JPEG to Google and can incur charges. It does not capture your screen or microphone. It validates a proposed click without executing it. Use a private configuration file containing `GEMINI_API_KEY`. Keep the file out of version control.

With FFmpeg built with Flite and drawtext, run the following from the repository root. The rectangle uses coordinates normalized to 0–1000. The expected bounds stay local.

```sh
mkdir -p out
ffmpeg -f lavfi -i "flite=text='Click morning slot':voice=rms" -ar 16000 -ac 1 out/command.wav
ffmpeg -f lavfi -i "color=c=0xeff3f9:s=1000x600,drawbox=x=80:y=240:w=390:h=150:c=0x2156bf:t=fill,drawbox=x=530:y=240:w=390:h=150:c=0x2156bf:t=fill,drawtext=text='Morning slot':x=140:y=290:fontsize=42:fontcolor=white,drawtext=text='Evening slot':x=590:y=290:fontsize=42:fontcolor=white" -frames:v 1 -threads 1 -q:v 2 out/slots.jpg
node tools/check-duplex-live.mjs --env .env --audio out/command.wav --image out/slots.jpg --target 80,400,470,650
```

Add `--local-hints` to warm the installed speech pack before connecting and run local Tesseract on the fixture. The desktop app instead starts loading asynchronously on microphone activation. Timestamps are milliseconds from test start. Compare `proposed - lastVoiced` for speech end to proposal, and `endpoint - lastVoiced` for detected silence. `firstPartial` records a hint. Only `firstPreview` records an OCR match. Either may be absent, especially with short or ambiguous speech. The check passes only for one click in the specified rectangle.

Add `--incremental --local-hints` for the single-model OCR path. `earlyMatch` indicates a target located during speech, `directMatch` indicates a match after speech and `modelProposal` means Gemini received a separate tool request. `ms.networkEnd` records the first activity-end signal sent to Gemini. It can precede the local `ms.endpoint` in Fast mode. Only `ms.proposed` includes transcript stability and final OCR binding.

## DeepSeek screenshot and OCR comparison

Use the synthetic `out/slots.jpg` from the Gemini example above. The command below makes billable requests with `DEEPSEEK_API_KEY`. It sends the JPEG directly to DeepSeek, then uses the same model with fresh local OCR instead of pixels. It alternates the order between rounds. Add `--proxy` to measure the configured text gateway separately. Only that last option sends OCR text to the gateway. Each successful run checks one click proposal against the known rectangle without executing it.

```sh
node tools/benchmark-deepseek-input.mjs --env .env --image out/slots.jpg --rounds 4
```

## Reproduce the two v0.3.0 desktop workflows

The recorder opens a private workspace with two editable test windows. It enters prompts, handles the approval UI and creates a physical takeover event with xdotool. The app sends the pointer and keyboard events to the form. The script reads the resulting local storage in a fresh profile. The fixtures do not submit anything to an external service.

The [full workshop](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-full.mp4) and [full quote comparison](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-full.mp4) preserve the desktop view. The 1600 × 900 edits use crops from these captures, explanatory text and transition tones. The comparison ends with a short hold on the verified draft. The two previews in the recordings table play at 2×.

The [14-second clip](media/voice-takeover.mp4) at the top of the README is a cut from the full workshop recording. The [recording script](../tools/demo-workflow.mjs) routes synthesized English speech through a virtual microphone, approves the morning slot and enters a title by text. After the attendance changes, a scripted pointer click pauses the pending save. The script checks that no agenda has been saved at that point. The full recording continues with a new time and a separately approved save.

Use an empty 1440 × 900 Xvfb display with a compositor, xdotool, Tesseract with English data, an English locale and FFmpeg with x11grab, libx264 and Flite. Install the speech model with `npm run voice:install`. Run from the repository root.

```sh
mkdir -p out
ffmpeg -f lavfi -i 'flite=text=Click morning slot:voice=rms' \
  -af 'adelay=500,apad=pad_dur=3,atempo=0.94' -ar 16000 -ac 1 out/agenda.wav
xvfb-run -a -s "-screen 0 1440x900x24" sh -c \
  'xcompmgr -n & SKYDIVE_PRIVATE_XVFB=$DISPLAY npm run demo:workflow -- agenda'
```

The **agenda** test connects this synthetic WAV to Electron's fake microphone. It checks that the morning slot is selected, takes over while Save is awaiting approval, verifies that the first draft was never written, then checks the saved evening slot and title. The attendance counter rises from 10 to 18 just before takeover. The last local shortcut circles the evening button by its normalized coordinates. The test verifies the circle center against the button bounds. The synthetic audio is a controlled example. Some voices and speaking rates failed to match the button in our other attempts. Set `SKYDIVE_TEST_WAV` to use a different test WAV, and use that same file for the mix. To include the speech track in the silent screen recording, align the WAV to the microphone event.

```sh
delay=$(node -p "require('./out/workflows/agenda-run.json').events.find(e => e.event==='microphone').ms")
ffmpeg -i out/workflows/agenda-raw.mp4 -i out/agenda.wav \
  -filter_complex "[1:a]adelay=$delay,apad[a]" -map 0:v -map '[a]' \
  -c:v copy -c:a aac -b:a 96k -shortest -movflags +faststart out/agenda.mp4
```

The **quotes** test requires a configured DeepSeek text provider. It sends cropped OCR labels, the goal and action history and can incur API charges. Use `deepseek-v4.1-flash` or the same ID followed by a hyphen and four digits, such as `deepseek-v4.1-flash-1017`. Other primary IDs, including eight-digit suffixes, use screenshots. Set up only the designated test windows on the display.

```sh
xvfb-run -a -s "-screen 0 1440x900x24" sh -c \
  'xcompmgr -n & SKYDIVE_PRIVATE_XVFB=$DISPLAY SKYDIVE_TEST_MODEL=1 npm run demo:workflow -- quotes'
```

The verifier reads every quote from the source table independently of OCR. It computes eight units plus one shipping fee, excludes totals above USD 400 and lead times over two days, and chooses the cheapest remaining offer. Before approving the save it checks the vendor, total, calculation terms and lead time. It checks the saved record again after the run. These fixture-specific assertions are part of the recorder. In ordinary use, review the form yourself. OCR, speech recognition and provider responses can vary. A raw recording may exist even when a check fails. Require a successful exit and a fresh `*-run.json` with a verified event.

The released quote recording shows **8 actions in 17.70 seconds** from task start through final observation, including scripted approval time. The app reported 10,303 tokens across the workflow. The video also shows the prompt and final report. These are measurements from one successful run. During development an earlier run selected an incorrect vendor. The recorder now checks the draft before approving Save. The agenda recording uses no model API.

## Additional regression checks

- `SKYDIVE_TEST_OCR=1` on the private X11 test adds a same-name button outside the selection and replaces the approved target with a decoy before dispatch. The test checks for zero clicks during that attempt and a successful click after restoring the intended target.
- `SKYDIVE_TEST_SWITCH=1 SKYDIVE_ALTERNATE_MODEL=gpt-6-luna npm run test:desktop` with DeepSeek configured as the primary model checks both consent notices and switching in the practice canvas. Switching alone does not make a request.
- Set `SKYDIVE_TEST_EXECUTABLE` to the absolute path of the [extracted Linux binary](packaging.md) to run the desktop and X11 checks against that distribution. Use an empty temporary profile and a dedicated X11 display.
- The release checks ran inside a container on an isolated Xvfb display. Electron's Chromium sandbox was disabled for those test processes. The distributed launcher does not set this flag. Launch on a desktop with a working sandbox.

## Recording a real browser search

The [recorder](../tools/demo-native.mjs) opens Chromium in a separate process on a private 1280 × 800 display. A local field guide uses the practice canvas artwork. Open Skydive sends the native Find shortcut, then types the query. A test script approves the two review prompts and verifies the browser actually scrolled to the last entry. The final check compares the OCR annotation with the displayed meeting time. The page has no search implementation. No remote model is required.

Install the Chromium build for Playwright, Tesseract with English data, Xvfb, xauth, xcompmgr, xdotool, FFmpeg and appropriate fonts. Run only in a disposable environment.

```sh
npx playwright-core install chromium
xvfb-run -a -s "-screen 0 1280x800x24" sh -c 'xcompmgr -n & SKYDIVE_PRIVATE_XVFB=$DISPLAY node tools/demo-native.mjs'
```

For the Chinese recording, export `SKYDIVE_DEMO_LANG=zh` before launching. Both language versions use a normal-speed recording. Inspect [English events](media/chromium-search.json) or [Chinese events](media/chromium-search-zh.json). Use [the same English page](field-guide.html) or [its Chinese version](field-guide-zh.html) to follow along in a browser.
