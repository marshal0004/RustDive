# Open Skydive performance

## Duplex controls

Audio, screen sampling and action proposals run concurrently. By default, a transcript fragment can highlight a target. [Single-model speech](#single-model-voice) allows early planning with explicit consent. Execution waits for the complete request unless you also enable [step-by-step execution](#continuous-execution). Desktop execution uses the system pointer.

1. **Connection and audio.** Applying Live settings starts the connection. Opening the microphone waits for setup. The audio worklet sends 10 ms of mono PCM per message, 160 samples at 16 kHz or 240 samples at 24 kHz. Halving the packet duration also doubles message frequency. The duration describes local buffering, not network or inference latency.
2. **Screen sampling.** A voice onset requests a frame without waiting for the periodic sampler. One background capture can be outstanding. Pausing, switching turns or changing the foreground window invalidates an old sample. Gemini accepts at most one background frame per second here. A separate still anchors the action request.
3. **Default local preview.** With desktop OCR enabled, a single positive command such as “click Save note” can produce a temporary ring after a 95 ms debounce. The label must be unique. Hints expire after 1.2 seconds and disappear on revision or lost focus. With a speech pack installed, Gemini can use a local decoder until the provider supplies a partial. A cold or inaccurate decoder can miss the preview. The local hint never replaces Gemini's transcript.
4. **End of speech.** Gemini needs at least 100 ms of voiced samples. Fast ends after 400 ms of quiet and other speeds after 500 ms. An unfinished provider hint such as “click on the” extends the threshold to 800 ms. OpenAI Realtime uses server voice activity detection. The local recognizer has separate thresholds.
5. **Takeover.** A new utterance invalidates earlier callbacks and pending actions. Stop or Esc also mutes the microphone. Gemini starts a fresh connection on the next unmute because some transcript events lack a turn ID. A correction cannot undo input already delivered.
6. **Action feedback.** A model plans one interaction per observation. A click and a single field edit may stay together if the window remains the same. An explicit wait is respected. Otherwise the app samples immediately after input, then waits 50 ms and a further 150 ms only if needed. Only the last sample goes to the planner. An unchanged screen blocks a further input or completion claim. An unrelated animation can still change the image digest.

Set `SKYDIVE_TIMINGS=1` when launching the app to log stage names and milliseconds. `liveReady` measures connection setup. `firstPartial` and `speechEndpoint` start at speech detection for Live and the first decoder result for local speech. `screenFeedback` starts when input dispatch returns. `approval` includes human decision time. See [the opt-in replay](testing.md#gemini-live-replay) for a separate measurement using synthetic files.

## Continuous execution

**Run each step as you speak** is an optional extension of Fast single-model voice. It uses the selected provider for both advance localization and ordinary planning. DeepSeek Vision uses local speech recognition and sends images directly to `deepseek-flash` with thinking disabled. Gemini uses `gemini-4-live` with `MINIMAL` thinking and one Live connection. A second decision model, custom instructions and the text-only route are excluded.

1. **Resolve a clause while listening.** The [speech controller](../desktop/voice-flow.mjs) accepts up to eight clauses. An explicit boundary such as “then” or “然后”, a recognizable next instruction and a 140 ms stable prefix allow a bounded first step. A clause can mark a control, scroll or propose a click. Every desktop click needs manual approval. The last clause waits for the endpoint. A free-form final instruction goes to the same provider with earlier steps omitted. Normal planning handles requests outside the grammar before any step starts.
2. **Keep an up-to-date view.** The [local sampler](../desktop/visual-stream.mjs) keeps one frame, allows one capture in flight, and backs off from 100 to 800 ms on a static screen. It discards stale frames on input, focus changes or interruption. The local rate is independent of the network video rate. With separate consent, opening the mic sends one screenshot for a read-only list of controls. This can incur charges before speech. Only unique eligible labels qualify. Match the current window and target pixels again within 30 seconds. A miss uses the same model and can take an extra round trip.
3. **Check the result while hearing the next instruction.** A completed prefix stays in one task history. The app clears its marker and takes a fresh image after approval. A changed, hidden or blank target blocks the click. After dispatch, a local check looks for a change at the target or a broad transition. A literal single click with a persistent target repaint can finish locally. A repaint cannot prove that a file was saved or a transaction succeeded. For the practice canvas, the app checks the actual selected state.
4. **Revise the remaining steps.** “Click Sunset then click Search actually click Help” can replace the unissued last step. Changing an issued step, saying stop, losing focus or taking over can cancel the task. Completed input stays applied. In continuous mode Gemini buffers the onset locally until it detects 100 ms of voiced audio, then streams subsequent blocks. Only formal provider text may authorize a clause. Interim hints can veto it. On cancellation or an ambiguous new voice turn, reopen the mic and repeat the request on a fresh connection.

### Desktop measurements

[Reproduction instructions](testing.md#continuous-voice-on-a-private-x11-desktop) and [trial records](benchmarks/continuous-voice.json) cover a private Linux X11 display at 1440 × 900. One synthetic English voice operated a separate six-button Electron window through the native driver. Both providers were live. The fixture checked the proposed point with a six-pixel inset and verified actual clicks, order, duplicates and selection state. A script approved each eligible proposal. Human reaction time will add to click latency.

All times below start at the last audible PCM packet. **Review** ends at the first correct proposal shown for approval. **Click** ends at the trusted event in the fixture. Completion also requires the expected application state and a single successful task result. Times exclude startup and the 5.8 seconds of leading silence available for speech loading and optional localization.

| Matched six commands per route | Review median, ms | Click median, ms | Correct clicks | Completed |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek Vision, previous build `ea5d72b` | 1,088 | 1,138.5 | 6/6 | 6/6 |
| DeepSeek Vision, continuous | 1,018.5 | 1,143 | 6/6 | 6/6 |
| DeepSeek Vision, continuous with prelocation | 637.5 | 764.5 | 6/6 | 6/6 |
| Gemini Live, previous build `ea5d72b` | 1,466 | 1,519 | 6/6 | 2/6 |
| Gemini Live, continuous | 1,417.5 | 1,545.5 | 6/6 | 6/6 |
| Gemini Live, continuous with prelocation | 711 | 841.5 | 6/6 | 6/6 |

The first six trials per route in the expanded prelocation run below also appear in the matched comparison. Six labels were rotated through four positions each. A second set used Preview, Home, Morning slot, Evening slot, Favorite and Forest. Both routes passed 6/6 additional trials. DeepSeek needed fresh planning for Evening slot, taking 1,134 ms to review. A separate offline replay misheard that phrase. A successful click does not imply a word-perfect transcript.

| Prelocation enabled, 24 trials each | Review median / p95, ms | Reviews under 800 ms | Click median, ms | Median center error | Completed | Duplicate clicks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DeepSeek Vision | 626.5 / 667 | 24/24 | 752.5 | 9 px | 24/24 | 0 |
| Gemini Live | 738.5 / 1,056 | 18/24 | 866.5 | 2 px | 24/24 | 0 |

The p95 uses the nearest rank. These large buttons, quiet recordings and repeated layouts give a narrow estimate of localization. Performance on small icons, noisy rooms, other languages, independent applications and different networks remains unmeasured here. Prelocation shifts model work into the time before speech. Speaking immediately after opening the mic can forfeit the benefit.

### Corrections, failure cases and remaining gaps

The development runs exposed several distinct failure modes. An early Gemini run prepared only three of six control lists in time. Empty index turns now allow one text-only retry with a new request ID. Audio cancels outstanding indexing. In the first 24-trial matrix two Gemini reviews were correct but the post-approval image differed. Starting a new capture after clearing the marker fixed the observed failures without loosening the target check. Hiding the reviewed button deliberately blocked **both** routes with zero driver clicks.

In the longer three-step replay, the local recognizer briefly produced “but” in the middle of “button”. That initially stopped execution after one click. The controller now freezes an idle suffix until the next fragment resolves the ambiguity. A pending authorization still gets revoked. Both routes also applied the correction from Search to Help without clicking Search or repeating Sunset.

In an earlier Debian package replay, the second DeepSeek proposal missed Forest. The test withheld approval. Offline replay showed that “Forest” sometimes became “first” as the length of the initial silence changed. Continuous DeepSeek speech now retains up to 160 ms of quiet audio before the first sample reaching 0.003 peak amplitude. Subsequent pauses are untouched. With the same synthetic clip starting 240 to 397.5 ms before the first sample above 0.01, in 10.5 ms increments, correct recognition of Forest rose from 6/16 to 16/16. The test varies alignment only. The updated Debian package was extracted in a private directory and both providers completed the same three clicks.

| Selected replays, native click times relative to end of speech, ms | DeepSeek Vision | Gemini Live |
| --- | --- | --- |
| Short three-step request, packaged app | −589, +358, +672 | +716, +1,095, +1,495 |
| Long three-step request | −1,848, −248, +662 | +791, +1,024, +2,088 |
| Correction to Help | −606, +673 | +865, +1,280 |

Each cell is a single replay. A negative value means the click occurred during speech. DeepSeek can start while listening, but can still wait for later clauses or a fresh model call. Gemini took 379 and 400 ms between clicks in the short sequence. In the long sequence one fresh lookup stretched the last interval to 1,064 ms. Neither provider consistently meets a 500 ms inter-click target across utterances. The server supplied Gemini's formal transcript after the endpoint in these replays. The optional local transcript and early visual feedback never substitute for that authorization.

[OpenAI's Skydive description](https://openai.com/index/meet-skydive/) reports starting work during speech. Its published action-speed comparison starts with new visual information. The speech-to-review and simulated-approval measurements here have different boundaries. These tests do not establish performance parity, task accuracy on general desktop workloads or a speed ratio to Skydive.

The JSON arrays use the column names in `fields` and `stepFields`. The route `vision` denotes native DeepSeek Vision. Use `baseline` for the previous build. For continuous, prelocated and additional labels respectively, use `alignedordinary`, `alignedmatrix` and `alignedextra` for DeepSeek, and `ordinary`, `final` and `holdout` for Gemini. The alignment change only affects DeepSeek. `moved` is the negative control. `debreplay` and `package` are the earlier and updated package runs. For long and corrected sequences see DeepSeek `aligned` layouts 5 and 0, and Gemini `pipeline` and `rerun`. Other records are intermediate runs, including failures. `indexMs` starts at warmup. `geminiPlanStartMs` is a diagnostic offset from turn start. Earlier index traces include preview checks. The records contain no images, audio, keys or free-form model responses.

## Single-model voice

Choose **DeepSeek Vision** or **Gemini Live**, then select Fast and **Single model · Plan as you speak**. Early planning defaults off and is mutually exclusive with the second-model goal check. Review the sharing scope before applying. A discarded request may still incur charges.

| During speech | After the endpoint |
| --- | --- |
| DeepSeek Vision runs local ASR. On Fast, a [recognized single action](../desktop/voice-intent.mjs) can start planning after 25 ms of stability. The model receives the current image and the fragment. Other candidates use a 100 ms delay. The optional text route sends OCR text or canvas controls. | Reuse a step only if the final command, foreground, scene digest and gesture agree. Desktop coordinates stay unchanged. On the practice canvas a click inside the center half of a known control can snap to its center. Longer instructions use the complete goal. |
| Gemini Live streams speech and samples the screen on one connection. An optional speech pack provides local hints. Only the provider transcript can establish the goal. | While checking 95 ms of transcript stability, match a unique control or OCR label. On Fast, a desktop with OCR off can also request a visual proposal for a recognized single action during this window. A revision invalidates that proposal. Ambiguous, compound and customized requests wait. |

Both paths prioritize the next action. The DeepSeek request keeps [thinking disabled](https://api-docs.deepseek.com/guides/thinking_mode/) and limits simple Fast proposals to 256 output tokens. Other planning requests retain the full prompt and budget. For `gemini-4-live`, the app explicitly requests [MINIMAL](https://aistudio.google.com/docs/live-api/thinking). This is also the provider default. Custom Live models receive no level override. After a recognized single voice click without custom instructions, a second model call can only report the result or uncertainty. Another click is rejected.

**Short pauses in Fast mode.** DeepSeek Vision uses a temporary stream of the same local recognizer for short commands. After 180 ms of actual quiet, the app pads only this speculative stream with silence to obtain a possible ending. This costs extra CPU. A compatible hint can start a request. Resuming speech withdraws the hint. The primary decoder can flush its remaining context after 400 ms of real quiet and must supply its own final text.

Gemini can signal the end of a short upload after 220 ms of quiet for a recognized command or 300 ms for a short phrase with little or no transcript. The local guard remains at 400 ms and can extend to 800 ms for an unfinished phrase. If speech resumes between early upload closure and that guard, the app discards the turn and asks for a repeat. This avoids joining late transcript fragments to a different command.

An unclaimed draft expires after 2.2 seconds. A command ending in an incomplete phrase such as “click on the” can span a local ASR boundary for up to 1.2 seconds. A stop command during the gap cancels the draft. On the DeepSeek route, 50 ms of sustained audio above the energy threshold can pause an active operation before the first words arrive. Background noise can also trigger a pause. Temporary marks never move the physical pointer. Early desktop clicks require explicit approval. OCR clicks re-read the label before native input.

### Earlier single-action tests without continuous execution

#### Last voiced packet to first action

The [Electron replay](testing.md#single-model-voice-replay) used a synthetic microphone on Linux X11, the same English “Click Sunset” recording and the practice canvas. Fast and incremental planning were enabled for both revisions. The baseline was `e8f0fd4` with the same test meter. Each cell shows the median of three runs in milliseconds from the last voiced PCM packet. Each run had one correct click and completed.

| Route | Endpoint | Action received by renderer | First DOM click | Completion |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek Vision, baseline | 1,114 | 1,232 | 1,336 | 2,105 |
| DeepSeek Vision, updated | 597 | 869 | 882 | 1,208 |
| Gemini Live, baseline | 400 | 662 | 762 | 1,075 |
| Gemini Live, updated | 401 | 662 | 674 | 995 |

DeepSeek's early request notification moved from 759 to 360 ms. On the canvas, the exact changed control state also removed one follow-up request. Gemini matched the provider transcript against the canvas locally in both versions. Its median dispatch time stayed flat. Fast canvas clicks now move directly to the target with a cancellable 12 ms pause, saving most of the animation delay. The desktop driver already used direct clicks.

Individual click times were 1,297 / 1,555 / 1,336 → 1,146 / 773 / 882 ms for DeepSeek and 762 / 763 / 732 → 674 / 627 / 831 ms for Gemini. The last Gemini run was slower. This small replay excludes startup and human approval. It cannot isolate a model speedup or predict desktop, noisy speech or multi-step performance.

### Desktop voice to review

We alternated the same two revisions on an isolated 1440 × 900 Linux X11 display, using the same synthetic utterance and a separate disposable window. An approved native click changed a button from “Sunset” to “Saved locally”. The test checked the proposed position against the known center before approving, within 15 units on each 0–1000 axis. Each route used the same audio injection method across revisions. Gemini used a synthetic microphone stream to keep real screen capture available.

| Route | Last voiced packet to review, ms | Median, ms | In tolerance | Native click and subsequent verification completed |
| --- | --- | ---: | ---: | ---: |
| DeepSeek Vision, baseline | 3,469 / 1,599 / 1,189 | 1,599 | 3/3 | 2/3 |
| DeepSeek Vision, updated | 1,385 / 1,310 / 1,623 | 1,385 | 2/3 | 2/3 |
| Gemini Live, baseline | 1,318 / 1,351 / 1,214 | 1,318 | 3/3 | 1/3 |
| Gemini Live, updated | 947 / 1,168 / 1,306 | 1,168 | 3/3 | 3/3 |

These times include all proposals, including a wrong one. They stop when the review appears and exclude approval time. In three baseline runs a repeated action was blocked after the first successful click. In the last updated DeepSeek run there was no early request. The last observed partial differed from “Click Sunset” and the proposal was at (500, 440) for a button centered at (379, 546). The test withheld approval. The trace cannot distinguish an ASR error from a grounding error. After this comparison we also required manual confirmation for first-round incremental DeepSeek desktop clicks when an early proposal is unavailable. This guard prevents countdown approval. It cannot correct a misplaced target.

### Earlier endpoint-only replay on Linux X11

The [Electron replay](testing.md#single-model-voice-replay) used Fast, the same English “Click Sunset” recording, a synthetic microphone and the practice canvas. Times below are from the detected endpoint to the first DOM click. They exclude speech, the silence threshold, startup and any human approval. Three runs per setting are a smoke check. The model and network varied between runs.

| Route | Off, ms | On, ms | Median off → on | Correct single click and completion off → on |
| --- | --- | --- | --- | --- |
| DeepSeek v4.1 Flash with local ASR | 376, 399, 306 | 107, 109, 107 | 376 → 107 | 3/3 → 3/3 |
| Gemini Live | 1,383, 1,048, 1,765 | 375, 1,341, 379 | 1,383 → 379 | 2/3 → 3/3 |

The last Gemini baseline clicked twice and did not complete. Its first click is included in the timing. DeepSeek started the request 393, 376 and 375 ms before the endpoint in the three enabled runs. An earlier development run waited 3,892 ms after the endpoint for the first click, so early planning cannot guarantee a fast model response. Gemini used the provider transcript and a direct canvas match in the three enabled runs. Audio and video still went to Google. The practice canvas verified the requested change from fresh control state, saving a follow-up planning call. These results do not predict arbitrary desktop task latency.

The separate [OCR replay](testing.md#gemini-live-replay) used “Click morning slot” and a synthetic two-button image at Normal speed. One run per setting gave 1,665 ms off and 765 ms on from the last voiced packet to a validated proposal. Both proposals fell inside the target. This check never pressed a button.

### DeepSeek input comparison

The [input replay](testing.md#deepseek-screenshot-and-ocr-comparison) starts with a JPEG in memory and ends with a validated action proposal. Speech recognition, capture, approval, pointer movement and post-click verification are outside this measurement. It uses fresh Tesseract reads, so unchanged screens with OCR cache hits can be faster.

| Input for “Click Morning slot” | Four trials, ms | Median | In target |
| --- | --- | --- | --- |
| Official `deepseek-flash`, screenshot | 497, 517, 502, 382 | 499.5 ms | 4/4 |
| Official `deepseek-flash`, OCR and text | 582, 481, 564, 476 | 522.5 ms | 4/4 |
| Configured `deepseek-v4.1-flash` text gateway with OCR | 499, 331, 329, 319 | 330 ms | 4/4 |

Both official runs disabled thinking and used the same endpoint with the respective image and text planner prompts. OCR took a median 174 ms in the second row. The image request body was 41,029 bytes versus 4,176 bytes for the text request. The 23 ms median gap is small compared with the variation across trials. The third row uses a different service path. A separate three-icon test contained no visible labels. Local OCR returned no matching name for the magnifying glass. The image proposal landed inside the correct button in 401 ms on one trial.

The native vision route also handled the synthetic “Click Sunset” practice command. Planning began 351 ms before endpoint detection. The first click followed the endpoint by 335 ms. In a separate private X11 note window, both vision and text reused their early proposal within the same selected workspace. Each waited for a scripted approval, clicked once and confirmed the changed screen. Full-screen trials were less consistent. OCR sometimes missed the target, and one vision trial clicked correctly but failed the follow-up check. Restricting the workspace can reduce irrelevant content. This does not guarantee recognition or successful verification on other desktops.

## 0.4.0 preview

### Speech and visual input in the updated preview

[Five synthetic Mandarin clips](benchmarks/speech04.json) were replayed at 16 kHz in 20 ms blocks with two seconds of trailing silence. Fast now uses a 400 ms endpoint and Normal uses 550 ms. A shorter threshold split a longer command during testing. All five clips produced one final transcript each, identical between modes. Three finished 160 ms earlier in the audio stream, including both seating commands. The poster and bass commands finished at the same position. Both modes made some of the same homophone errors. This measures the position in the audio stream, excluding microphone, network and execution latency. Reproduce with `npm run benchmark:speech -- file1.wav file2.wav` using the installed speech pack and FFmpeg.

In Fast desktop mode without local OCR, visual planning requests now use JPEG quality 78 instead of 90. We decoded three previously captured 1120 × 820 JPEGs from the practice app and measured Electron 45.7.0 nativeImage.toJPEG at both settings, before base64 encoding. [The three images](benchmarks/frames04.json) totaled 391,852 bytes at 90 and 258,754 bytes at 78, a 34% reduction. This small recompression test does not measure recognition quality, token use or server inference time. Use Normal for small text.

The earlier 0.4.0 preview used a fixed delay. A fast model click with a recorded frame waited 80 ms before the next observation, down from 160 ms. If the frame digest matches the one before input, the app gives the screen another 100 ms and samples it again. The model cannot finish in the same batch as an input. An unchanged observation blocks a completion claim. A different image can still reflect an unrelated animation. Nearby repeat clicks and duplicate text can stop the task before the next input.

When live speech begins, the app requests a frame immediately, subject to capture permissions and any capture already in flight. It keeps the 850 ms periodic sampler. A connection test sent a short text request to DeepSeek and opened a Gemini Live session in separate checks. Neither sent audio or an image. These checks measure reachability only.

### One click, two windows

A private 1440 × 900 Linux X11 display alternates buttons 1,079 pixels apart with fast pointer movement, two warm-ups and 12 measured clicks. The clock starts inside the approval handler and stops when the other window receives its trusted event. Every successful trial requires exactly one click on the expected button. Speech, network calls, recognition and human decision time are outside this measurement.

| Build | Correct | Click p50 | Click p95 |
| --- | ---: | ---: | ---: |
| [0.3.0 source, 3ed71fa](benchmarks/x11-before-next.json) | 12/12 | 59.1 ms | 61.4 ms |
| [0.4.0 preview source](benchmarks/x11-after-next.json) | 12/12 | 25.9 ms | 27.5 ms |
| [0.4.0 preview Debian package](benchmarks/x11-deb-04.json) | 12/12 | 27.4 ms | 34.6 ms |

The source comparison cuts median time by 56%. The second run preceded the package version bump, so its raw version field still reads 0.3.0. Fast single clicks on Linux use an 8 ms settling delay and a 16 ms button hold. The app still checks the final pointer position, display and takeover signal. OCR clicks, double clicks, drags, macOS and Windows keep their previous timing. The sample is too small to estimate rare misses.

### Identical screen reads

[Reproduce the OCR check](../tools/benchmark-ocr.mjs) with `node tools/benchmark-ocr.mjs` and Tesseract with English data on PATH. It alternates ordinary recognition with a fresh read and an immediate repeated read of the same in-memory [800 × 560 screen](../tests/note.jpg). Every result must match the first and include the target. [All 12 runs](benchmarks/ocr-next.json) use nearest-rank percentiles.

| Read | p50 | p95 |
| --- | ---: | ---: |
| Two Tesseract passes | 279.101 ms | 328.932 ms |
| Fresh read with digest | 278.676 ms | 326.508 ms |
| Same image and language | 0.091 ms | 0.155 ms |

Every desktop check takes a new screenshot. The reader keeps only one SHA-256 digest and its text boxes in memory for up to 3.5 seconds. A single changed byte, a language change or clearing memory forces new recognition. Capture time is excluded. These results do not predict reuse on moving pages or efficiency across a full task.

### Live providers

DeepSeek Vision and Gemini Live use independent credentials. One synthetic Save note image produced a correct proposal after 673 ms on DeepSeek and 891 ms on an established Gemini connection. The Gemini WebSocket setup took an additional 759 ms. These observations used different network paths and one trial each. No OS input was sent.

Early spoken trials timed out or selected the title field. Gemini now waits for input transcription before asking for a plan, discards unrelated tool calls and keeps single-click review enabled. Optional text matching runs OCR and planning concurrently, then binds proposed clicks to unique labels. One synthetic English utterance using this route located the button correctly, 1,323 ms after local speech detection ended. Real microphones, accents and Chinese speech need more testing. Neither a voice accuracy rate nor a provider ranking can be inferred.

For an HTTP proxy, export `HTTPS_PROXY` and optionally `NO_PROXY` in the launching shell before starting the app. The Gemini connection uses a dedicated HTTPS agent. Use Node 22.21+ or 24.5+ for that option when running adapters outside Electron. The app never runs a shell profile or changes the system proxy.

---

# Earlier checks in Open Skydive 0.3.0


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
