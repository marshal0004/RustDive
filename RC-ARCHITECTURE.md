# RC — Architecture

RC is the merged assistant: **LocalDive's voice hands** around **Friday's
brain**, with the hot voice-path logic ported to Rust and verified byte-exact
against the recorded behavior of the Python originals.

```
mic → LocalDive voice stack (Python + native audio libs)
        → rust/wake-rs       "was I addressed?"      (Rust, gated, live)
        → rust/commands-rs   stop/yes/no/then grammar, echo filter
                             (Rust, gated, live, inside LocalDive)
      → Friday Agent (persona, memory, tools, plugins)
      → LocalDive decide/act (screen: observe → click → type)
      → LocalDive TTS → speaker
```

Wake word: **"RC"** — `rc open the mail`, `hey rc what time is it`, or a bare
`rc` to greet. Anything that does not name RC is ignored.

## What is ported to Rust (and why those units)

The rust-anything skill profiled both codebases and every unit was triaged.
The two units below are the ones that are *hot*, *pure logic*, and *not
already compiled C underneath* — the only combination where a Rust port
pays for itself.

| Unit | Crate | Cases | Speedup | What it does |
| --- | --- | --- | --- | --- |
| `rc/wake.py` | `rust/wake-rs` | 462/462 exact, gate passed | 2.2× (call included) | Runs on **every finished sentence** from the mic: decides awake/asleep, extracts the request after the name. |
| `localdive/voice/commands.py` | `vendor/localdive/rust/commands-rs` | 923/923 exact, 100% line coverage, gate passed | 3.9× (call included) | LocalDive's whole voice-command grammar: `fixed_request` (multilingual command extraction), `yes_or_no`, `is_follow_up` ("then ..."), `without_echo` (a faithful port of CPython's `difflib.SequenceMatcher` to keep RC's own TTS voice from re-triggering it). |

Both ports carry the full recorded-case proof chain of the rust-anything
skill: `bridge → record → port → diff → bench → gate`, each gate passing on
build, recording, coverage, API surface, behavior (N/N exact), held-out
fresh+perturbed inputs, fmt, clippy, cargo test, no-unsafe, size, and
literals checks. Audit trails: `rust/audit.jsonl` and
`vendor/localdive/rust/audit.jsonl`.

## What stays Python — deliberately

Porting these would add PyO3 crossing cost to code that is already
vectorized C/C++ (the rust-anything skill's "already compiled" rule):

- `localdive/voice/audio.py`, `echo.py`, `vad.py`, `stt.py` — numpy /
  sherpa-onnx (CTranslate2/C++ underneath); the DSP math is native already.
- `localdive/perception/*` — PIL/mss image objects; capture is I/O-bound.
- Friday `browser/*` — Playwright drives a separate browser process (IPC, not CPU).
- Friday `main.py`, `config/*`, LocalDive `models.py`, `setup.py` — terminal
  I/O, env/filesystem reads, HTTP download plumbing; environment-bound,
  not compute.

This is the Phase 1 outcome from the porting plan (hot loops in Rust,
everything else in place). Phase 2 (Friday planner internals, LocalDive
decide core) and Phase 3 (single native binary) remain future work, to be
done with the same record/diff/gate recipe.

## Kill switches

The enable blocks in `rc/wake.py` and
`vendor/localdive/src/localdive/voice/commands.py` prefer Rust and fall
back to the Python original when the `.so` is missing:

```bash
RUST_ANYTHING_MODE=old  python -m rc voice   # Python originals for one run
RUST_ANYTHING_MODE=new  python -m rc voice   # force Rust, no fallback
rust-anything disable rust/wake-rs           # remove the enable block for good
```

Both built modules ship in the repo (`_native.abi3.so`), so RC runs on a
laptop without a Rust toolchain.

## Provenance

- `vendor/localdive/` — LocalDive (EschatiaLabs), Apache 2.0, trimmed to
  source (no build artifacts); upstream: github.com/EschatiaLabs/localdive
- `vendor/friday/` — Friday (alimaandev), MIT; upstream:
  github.com/alimaandev/Friday
- `rc/`, `rust/wake-rs`, the enable blocks and the ports — this repo.
