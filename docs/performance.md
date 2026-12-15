# Where the time goes in Open Skydive 0.3.0

## What we learned from Opensky

We reviewed [Opensky at 5dd3a07](https://github.com/saadkamal/opensky/tree/5dd3a07babe86a4aa2757c79a0e4684f41cc1242). Its [latency report](https://github.com/saadkamal/opensky/blob/5dd3a07babe86a4aa2757c79a0e4684f41cc1242/docs/latency.md) times some runs from the end of speech to the first action request. Our click clock starts at approval and ends inside a second window. The figures below compare two versions of Open Skydive on the same display. They cannot rank the two products.

| Design question | Evidence from Opensky | Decision in Open Skydive |
| --- | --- | --- |
| Does a simple command need a model? | [Local matching before inference](https://github.com/saadkamal/opensky/blob/5dd3a07babe86a4aa2757c79a0e4684f41cc1242/app/main.js#L714-L725) and [short-lived scroll context](https://github.com/saadkamal/opensky/blob/5dd3a07babe86a4aa2757c79a0e4684f41cc1242/app/commands.js#L61-L85) | [Match complete, single commands](../src/fast.mjs) in desktop mode. Keep the direction of the immediately preceding local scroll for 15 seconds. Explicit quoted labels use local OCR only on OCR routes. Conditional instructions go through normal planning. Realtime keeps its own turn handling. |
| Must the pointer take many intermediate steps? | [One step normally, 16 in slow mode](https://github.com/saadkamal/opensky/blob/5dd3a07babe86a4aa2757c79a0e4684f41cc1242/app/main.js#L468-L481) | [Fast mode](../desktop/control.mjs) moves directly for ordinary targets. Drags still follow a path. Human takeover, approval and target checks remain active. |
| Can startup work be reused? | [Warming a local CLI during typing](https://github.com/saadkamal/opensky/blob/5dd3a07babe86a4aa2757c79a0e4684f41cc1242/app/main.js#L685-L713) | The expensive local component here was speech recognition. [Keep model weights](../desktop/speech-pool.mjs) for up to 45 seconds after muting. Discard the old stream and late results. No speculative microphone activation or provider request. |

The [shortcut tests](../tests/fast.test.mjs) count requests and exercise invalid coordinates, guide mode, expired context and cancellation. Local shortcuts skip external inference, including when a compatible model is selected. The desktop review policy still applies.

## Clicks on Linux X11

One private 1440 × 900 Xvfb screen, scale 1, alternating targets 1,079 pixels apart, local mode, Fast pointer speed, Electron 45.7.0. [The test](../tools/benchmark-x11.mjs) calls the approval button's handler and records trusted pointer and click events in a separate window. Two warm-ups precede 12 measured clicks. Each must reach the expected button and coordinates exactly once. Percentiles use nearest rank among successes.

| Version | Correct | Pointer arrival p50 | Click p50 | Click p95 |
| --- | ---: | ---: | ---: | ---: |
| [0.2.0](benchmarks/before-x11.json) | 12/12 | 282.7 ms | 352.3 ms | 358.4 ms |
| [0.3.0 source](benchmarks/after-x11.json) | 12/12 | 1.4 ms | 58.5 ms | 63.0 ms |
| [0.3.0 final DEB](benchmarks/deb-x11.json) | 12/12 | 1.2 ms | 58.8 ms | 63.1 ms |

That is an 83% reduction in median approval-to-click time on this fixture. It excludes human decision time, model latency, OCR and speech. This small sample cannot predict timings on other operating systems. The source benchmark preceded final installer work.

## Local speech

[Replay data for six synthetic recordings](benchmarks/speech03.json) compares identical 16 kHz samples in 50 ms blocks. Fast changes the trailing-silence threshold from 550 to 320 ms. The first final transcript arrived 150–300 ms earlier in the audio stream. All six had the same transcript and segmentation across both modes. Only two matched the intended sentence. Four synthetic voices misread “Click morning slot” in both modes. This is an endpoint timing check with a small, difficult sample. It provides no evidence of improved accuracy or of typical recognition rates. Keep Normal for commands with mid-sentence pauses.

We also opened, muted and reopened a fake microphone with the same test clip. In the extracted Debian build the first worker reported ready after 4,282 ms. The second reported ready in under 1 ms at rounded millisecond resolution and processed the same command. This single pair measures worker readiness only. Audio capture and decoding take additional time. When muted, the worker ignores pending audio and drops stale callbacks. [Worker tests](../tests/speech-pool.test.mjs) cover these boundaries.

## REA inspection and screen sharing

We used REA 7.1.0 to repeat the [public bundle inventory](observations.md) and run `rea inspect-macho` on the arm64 executable. The dependency table has 80 entries including ScreenCaptureKit, AVFoundation and LiveKitWebRTC. Its SHA-256 is recorded in the inventory. The static data gives no frame cadence, latency, audio policy or private implementation details.

This prompted us to examine capture and microphone lifetimes separately. Our [Realtime adapter](../desktop/realtime.mjs) transmits audio while enabled. [The host](../desktop/main.mjs) requests screen samples during detected speech or an active task, pauses sampling for review and checks the session again before forwarding a late frame. A silent enabled microphone alone no longer starts periodic display sampling. [Simulated events](../tests/realtime.test.mjs) cover this behavior. A live Realtime connection remains unverified.

For the shipping Apple silicon package we also ran REA against the application extracted with `pkgutil --expand-full`. The application tree inventory covered container entries and the launcher was a 64-bit arm64 Mach-O, SHA-256 `281dc3405e7940b7f34aed0adcf1f8669d99e01899ed1190c80d42a042ff6496`. We separately checked the bundle identifier, version and microphone usage description. These checks do not establish notarization or desktop permissions.

## Reproduce

Use an isolated Linux test display only. Install the tools listed in [testing](testing.md). For the older revision, run the same benchmark script in a checkout of tag v0.2.0. The speech test needs FFmpeg, the local model and known test WAVs. Keep personal recordings outside the repository.

```sh
xvfb-run -a -s "-screen 0 1440x900x24" sh -c 'xcompmgr -n & SKYDIVE_PRIVATE_XVFB=$DISPLAY node tools/benchmark-x11.mjs'
node tools/benchmark-speech.mjs voice.wav rms-Click_morning_slot.wav
SKYDIVE_TIMINGS=1 SKYDIVE_TEST_WAV=voice.wav node tools/check-desktop.mjs
```
