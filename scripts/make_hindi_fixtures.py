"""Generate the Hindi speech fixtures for the translate-mode E2E tests.

Real spoken Hindi (gTTS, a real network voice), resampled to 16 kHz mono
16-bit wav — exactly what the microphone hands the voice loop. The two
sentences are the exact commands the user gives RC in Hindi:

  rc_youtube_kholo.wav  "आर सी यूट्यूब खोलो"      (rc, open youtube)
  browser_kholo.wav     "ब्राउज़र खोलो"             (open the browser)

Not run by pytest: a one-time generator, like scripts/measure_kws.py. The
wavs it produced are committed, so a machine without gTTS still runs the
tests that use them.
"""

from __future__ import annotations

import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

FIXTURES = Path(__file__).parent.parent / "tests" / "fixtures"

SENTENCES = {
    "rc_youtube_kholo.wav": "आर सी यूट्यूब खोलो",
    "browser_kholo.wav": "ब्राउज़र खोलो",
}


def to_16k_wav(mp3: Path, wav: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(mp3),
         "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", str(wav)],
        check=True,
    )


def main() -> None:
    FIXTURES.mkdir(parents=True, exist_ok=True)
    for name, text in SENTENCES.items():
        wav = FIXTURES / name
        if wav.exists():
            print(f"{name}: exists, skipping")
            continue
        tmp = wav.with_suffix(".mp3")
        subprocess.run(
            ["gtts-cli", text, "-l", "hi", "-o", str(tmp)],
            check=True,
        )
        to_16k_wav(tmp, wav)
        tmp.unlink()
        with wave.open(str(wav)) as handle:
            print(f"{name}: {handle.getnframes() / handle.getframerate():.1f}s of '{text}'")


if __name__ == "__main__":
    sys.exit(main())
