# RC — Setup on Arch Linux

RC is the merged assistant: **LocalDive's voice hands** (microphone, wake gate,
screen actions) around **Friday's brain** (persona, memory, tools, plugins),
with the hot voice-path logic **ported to Rust** and verified byte-exact
(1,385 recorded cases across two crates, all matching, both gates passed).

Wake word: **"RC"**. Say `rc open the mail`, or just `rc` to greet it.

## 1. System packages

```bash
sudo pacman -S --needed python python-pip rustup base-devel \
  tesseract tesseract-data-eng portaudio
```

`portaudio` is what `sounddevice` talks to for the microphone. For Chinese OCR
add `tesseract-data-chi_sim`.

## 2. Get the repo

```bash
git clone https://github.com/marshal0004/RustDive.git
cd RustDive
```

The layout:

```
rc/                  the merged app (wake gate, session, entry point)
rust/wake-rs/        the gated Rust wake-word port (built .so included)
vendor/localdive/    LocalDive source (voice stack; its rust/commands-rs is built too)
vendor/friday/       Friday source (the brain)
tests/               RC's tests
```

## 3. Python environment

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e .                 # RC itself (rc + rc-autostart commands)
pip install -e ".[voice]"        # microphone + speech stack
pip install -e ".[cat]"          # the on-screen cat (PySide6)
pip install -e ".[test]"         # pytest
```

Friday's brain needs its own requirements (in the venv):

```bash
pip install -r vendor/friday/requirements.txt
```

No `ollama` pip package is needed: the provider speaks Ollama's HTTP
API directly (httpx is already installed).

## 4. The Rust cores (already built)

The gated ports ship built (`rust/wake-rs/python/wake_rs/_native.abi3.so` and
`vendor/localdive/rust/commands-rs/python/commands_rs/_native.abi3.so`), so RC
runs without a Rust toolchain. To rebuild them from source:

```bash
rustup default stable
cargo install rust-anything
rust-anything build rust/wake-rs
rust-anything build vendor/localdive/rust/commands-rs
```

The enable blocks prefer Rust and fall back to the Python original when the
`.so` is missing. **Kill switches:**

```bash
RUST_ANYTHING_MODE=old rc voice   # run the Python originals for one run
RUST_ANYTHING_MODE=new rc voice   # force Rust, no fallback
rust-anything disable rust/wake-rs   # remove the enable block for good
```

## 5. A model for the brain

Friday's planner defaults to Ollama. On a 16 GB / RTX 2050 laptop the
4 GB of VRAM fit a 4B model but not an 8B one (measured: qwen3:4b runs
at ~22 tok/s on the GPU; qwen3:8b offloads to CPU and crawls at ~6):

```bash
sudo pacman -S ollama        # or the official install script
systemctl start ollama
ollama pull qwen3:4b          # the RC brain; qwen2.5:3b also works
```

Point Friday at it with `vendor/friday/config/providers.toml` (the
provider reads this file, not the `.env`):

```bash
cp vendor/friday/config/providers.toml.example vendor/friday/config/providers.toml
```

Then edit two lines in your copy — the example ships with
`provider = "openrouter"`, which dies without an API key:

```toml
[default]
provider = "ollama"          # was "openrouter"

[ollama]
model = "qwen3:4b"            # was "qwen2.5:1.5b"
```

Thinking models are handled for you: the provider sends `think=false`
plus a `/no_think` suffix so qwen3 answers instantly instead of
thinking for half a minute first. Set `think = true` in `[ollama]` if
you ever want the deep reasoning (much slower replies).

If Ollama is not running (or the model is not pulled), RC says so out
loud — "Ollama is not running… start it with 'ollama serve'" or "the
model 'qwen3:4b' is not pulled… run 'ollama pull qwen3:4b'" — and
keeps listening instead of crashing.

### Why the first reply used to feel dead (and doesn't now)

A successful wake used to be followed by 30-60 s of silence: the model
loading into VRAM plus the prefill of a several-thousand-token prompt,
with no feedback — it read exactly like a dead wake word. Three fixes:

- **Warm-up at startup.** `rc voice` and `rc text` prefill both prompt
  shapes (the planner's and the executor's) with one-token requests
  while you read the banner. Ollama caches the prefilled prompt (KV
  cache) for as long as it keeps the model loaded, so the first wake
  starts generating almost immediately. Startup prints
  `[rc] brain warm: the model is ready (12s).` — or `[rc] brain
  problem: …` with the exact fix if the server is down or the model
  is not pulled.
- **`[rc] thinking…`** prints the moment a request goes to the brain,
  so silence never looks like a dead wake again.
- **`num_ctx = 8192`.** Ollama's own context default (2048-4096) is
  smaller than RC's prompts — the tool schemas alone run past it, and
  a silently truncated prompt quietly wrecks planning. The provider
  sizes the window to the prompt; raise or lower it in `[ollama]` if
  your VRAM demands a trade.

The planner's prompt also stopped doubling its own size: the tool list
rides in its system prompt (prose, one line per tool) instead of being
sent again as `tools` JSON — a ~10k-token prefill cut to ~2k. The
executor still receives the full tool schemas; it is the one calling.

## 6. Run it

The cat (the JARVIS mode — this is the one you want):

```bash
rc            # or: python -m rc cat
```

A small white cat with sunglasses sits on your screen, above every window,
and listens the whole time. Say `rc open firefox` — the cat tips its
sunglasses down, shows what it heard in a bubble, thinks (foot tapping),
answers in voice, and clicks for you. Say `rc` alone and it says "Yes?".

- Drag the cat anywhere; double-click it to quit; right-click for
  mute/quit; it also lives in the system tray.
- It never needs a terminal again once installed (next section).
- No mic? `python -m rc text` is the same brain on stdin.

Voice-only mode (the same loop without the cat):

```bash
python -m rc voice
```

Then just talk: `rc what time is it` … `rc open firefox` … `rc stop`.
Anything you say without the name is ignored.

## 6b. Commands in Hindi: speak Hindi, RC works in English

The default ears (Moonshine) are English-only. Swap the listener to Whisper
with the `--hinglish` flag and RC sets the recognizer's task to `translate`
itself — no config editing for the task. Whisper then writes **English text
whatever you speak** — Hindi, Hinglish or any of its 90+ languages — in the
single decode, no second model, no extra pass. Your Hindi command
"ब्राउज़र खोलो" arrives at the wake gate as "Open the browser", the name
you speak as "R.C.", and the whole pipeline (wake gate, instant command
grammar, Friday's agent) works on English as if you had spoken it:

```bash
# 1. One-time download of the whisper model (~610 MB):
localdive models pull voice
# 2. Run with the hinglish flag:
rc voice --hinglish --debug
```

The flag sets both the recognition language (`hi`) and the task
(`translate`); `--debug` confirms it on startup:
`recognizer language: hi; task: translate`.

If you prefer to pin things in the config instead, `localdive config edit`
and add to the `[listen]` section — create `[listen]` at the end if the
file has none (a TOML file must not name the same section twice):

```toml
[listen]
model = "stt-whisper-small"
task = "translate"   # Hindi speech in, English text out — one decode
language = "hi"      # what you speak; "auto" if you mix freely
threads = 4          # CPU threads; more decode a whisper command faster
```

A task you pinned by hand keeps priority over the flag in either
direction; the flag only replaces the do-nothing default (`transcribe`).

While you speak, the terminal shows the English text growing (`[rc] live: …`),
the cat's bubble shows it too, and after the sentence: `[rc] heard: …`, the
answer, `[rc] awake: …`, `[rc] thinking…` — every stage is always visible, a
silent wake can no longer look like a dead one. Say "आर सी, यूट्यूब खोलो" and
RC wakes on the Latin "R.C.", extracts "open the YouTube", and answers in
English voice. The bare name wakes it too, on two independent paths: the
audio spotter fires on the spoken "arr-see" (the vendored keywords include
the bare names, so no "hey" is needed), and the wake gate matches the
transcript's "R.C.".

Without the `--hinglish` flag (or with a pinned `task = "transcribe"`),
behavior is unchanged: Whisper writes what you said in its own script,
Hindi arrives as Devanagari, and the wake gate knows those spellings too
(आरसी, अर्जी, आर सी) — but the translate path is the reliable one: the
name comes out Latin every time, and the whole command is English by
construction. If you already downloaded
`sherpa-onnx-whisper-small.tar.bz2` by hand, move it to
`~/.cache/localdive/models/downloads/` first and the pull verifies it
instead of downloading again.

Two decoder details are handled for you: sherpa-onnx caps a whisper decode
at 6 tokens per second of audio, which suits English but cuts Hindi (and
other syllable-per-token languages) off mid-word — sherpa-onnx logs `the
decode stopped at the token limit` and the brain never sees the whole
command. `load_stt` raises that limit to 32 tokens per second for every
whisper stream, so Hindi sentences arrive whole. Whisper small on CPU is
heavier than Moonshine: expect a little over a second per command on four
threads, and the live partial texts will update less often on a busy machine.

## 6c. Two microphones: the laptop and a Bluetooth headset

By default RC records from whatever the system default microphone is, and it
keeps that choice until it dies. A headset that connects later is invisible:
PortAudio lists devices once, at startup. A priority list fixes that — RC
switches to the first listed microphone that is plugged in:

```toml
[listen]
input_devices = ["WH-1000XM5", ""]   # the headset when it is there, "" the laptop default
```

Names match case-insensitively as substrings, so `"Sony"` finds
`"Sony WH-1000XM5, PipeWire Media Server"`. List the inputs with:

```bash
pactl list short sources            # Linux: the name column, without the .monitor ones
```

The headset takes over within about ten seconds of quiet (a switch closes the
microphone for a blink, so it waits for a pause in the conversation), and when
the headset disconnects RC falls back to the next entry — the laptop
microphone — by itself. Restarting RC works too; the list is re-read at start.

One Bluetooth fact to know: while the headset's microphone records, Linux
switches the headset to the hands-free profile, so replies played through the
headset sound like a phone call instead of the full Kokoro voice. Either
accept that, or keep the replies on the laptop speakers:

```toml
[reply]
output_device = "Speakers"   # the laptop's output; find names with: pactl list short sinks
```

## 7. Start with your login (no CLI ever again)

One command writes the autostart entry and the app-menu launcher:

```bash
rc-autostart
```

From the next login the cat is simply there. To undo:

```bash
rc-autostart remove
```

## 8. The cat's moods

| You see | It means |
| --- | --- |
| dozing, z's floating | idle for 2+ minutes; any noise wakes it |
| ears toward you, eyes moving | someone is talking |
| sunglasses tipped down, head up | it heard "rc" — your command is coming |
| looking up, foot tapping | thinking (the model is running) |
| mouth moving, tail flicking | speaking the answer |
| ears back, mouth round | something broke — it tells you in the bubble |

## 9. Tests

```bash
python -m pytest tests/ -q                       # RC (wake gate + session)
python -m pytest vendor/localdive/tests -q       # LocalDive suite, Rust units on
python -m pytest vendor/friday/tests -q          # Friday suite
```

## Troubleshooting

- **"The cat needs PySide6"** — `pip install -e ".[cat]"`, or use
  `python -m rc voice` (no window needed).
- **"The voice is not ready"** — run `localdive models pull voice` to
  download the speech models.
- **"No microphone"** — check `pactl list sources`; allow the microphone for
  your desktop session in privacy settings.
- **Wake word never triggers** — recognizers spell "RC" oddly; `rc/wake.py`
  accepts `rc`, `r c`, `are see`, `arcee`, `arsea`, plus greetings before it
  (`hey rc`, `ok rc`). Check what the STT transcript actually was — every
  sentence is logged (`[rc] heard: …`), and while you speak you see the live
  text growing (`[rc] live: …`). In Hindi, prefer `task = "translate"`
  (§6b): the name then arrives in Latin every time.
- **Ollama timeouts** — the first reply downloads/parses; keep `qwen2.5:1.5b`
  on CPU-only or 4 GB VRAM machines.
- **Long silence after a wake** — every sentence is logged and `[rc] awake`
  prints the moment the gate opens; `[rc] thinking…` prints the moment the
  brain starts. If you see nothing at all, the sentence never carried the
  wake word (run `--debug` for the reason it stayed asleep). If startup
  printed `[rc] brain problem: …`, fix what it says before blaming the wake.
- **"Error: Ollama is not running"** — the provider reached for the model
  server and nothing answered. `systemctl --user start ollama` (or
  `ollama serve` in another terminal), then check it with
  `curl http://localhost:11434/api/tags`.
- **"Error: the model '…' is not pulled"** — exactly what it says:
  `ollama pull <that model>`.
