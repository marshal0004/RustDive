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
pip install -e .                 # RC itself
pip install -e ".[voice]"        # microphone + speech stack
pip install -e ".[test]"         # pytest
```

Friday's brain needs its own requirements (in the venv):

```bash
pip install -r vendor/friday/requirements.txt
pip install ollama          # Friday's default model client
```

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

Friday's planner defaults to Ollama. On a 16 GB / RTX 2050 laptop:

```bash
sudo pacman -S ollama
systemctl start ollama
ollama pull qwen2.5:3b        # or qwen2.5:1.5b for more headroom
```

Point Friday at it via `vendor/friday/.env` if you change the defaults
(`OLLAMA_BASE_URL=http://localhost:11434`, `MODEL=qwen2.5:3b`).

## 6. Run it

Text mode (no microphone needed):

```bash
python -m rc text
```

Voice mode (LocalDive's listener; X11 or XWayland session for screen actions):

```bash
python -m rc voice
```

Then just talk: `rc what time is it` … `rc open firefox` … `rc stop`.
Anything you say without the name is ignored.

## 7. Tests

```bash
python -m pytest tests/ -q                       # RC (wake gate + session)
python -m pytest vendor/localdive/tests -q       # LocalDive suite, Rust units on
python -m pytest vendor/friday/tests -q          # Friday suite
```

## Troubleshooting

- **"The voice stack is not installed"** — `pip install -e ".[voice]"` failed or
  no microphone: use `python -m rc text`.
- **Wake word never triggers** — recognizers spell "RC" oddly; `rc/wake.py`
  accepts `rc`, `r c`, `are see`, `arcee`, `arsea`, plus greetings before it
  (`hey rc`, `ok rc`). Check what the STT transcript actually was.
- **Ollama timeouts** — the first reply downloads/parses; keep `qwen2.5:1.5b`
  on CPU-only or 4 GB VRAM machines.
