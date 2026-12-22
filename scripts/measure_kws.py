"""Empirically validate the vendored KWS spotter on real TTS speech.

Feeds 16 kHz float32 blocks (exactly what LocalDive's Microphone hands out)
to the real KeywordSpotter with the repo's keywords.txt and reports hits at
several thresholds. Not a unit test: a measurement to pick the default.
"""

from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent))

MODEL_DIR = Path(__file__).parent.parent / "vendor" / "kws-model"
FIXTURES = Path(__file__).parent.parent / "tests" / "fixtures"


def load_blocks(path: Path, block_seconds: float = 0.1) -> list[np.ndarray]:
    """A wav file as the microphone delivers it: mono float32 16 kHz blocks."""
    with wave.open(str(path)) as handle:
        rate = handle.getframerate()
        raw = handle.readframes(handle.getnframes())
    if handle.getsampwidth() != 2 or handle.getnchannels() != 1:
        raise SystemExit(f"{path.name}: expected mono 16-bit, fix the fixture")
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if rate != 16_000:
        # A real resample, not a decimation: linear interpolation is enough
        # for a keyword.
        target = int(len(samples) * 16_000 / rate)
        samples = np.interp(
            np.linspace(0, len(samples) - 1, target), np.arange(len(samples)), samples
        ).astype(np.float32)
    size = int(16_000 * block_seconds)
    return [samples[i:i + size] for i in range(0, len(samples), size)]


def run(threshold: float, score: float, blocks: list[np.ndarray]) -> list[str]:
    import sherpa_onnx

    ks = sherpa_onnx.KeywordSpotter(
        encoder=str(MODEL_DIR / "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx"),
        decoder=str(MODEL_DIR / "decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx"),
        joiner=str(MODEL_DIR / "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx"),
        tokens=str(MODEL_DIR / "tokens.txt"),
        num_threads=1,
        keywords_file=str(MODEL_DIR / "keywords.txt"),
        keywords_score=score,
        keywords_threshold=threshold,
        provider="cpu",
    )
    stream = ks.create_stream()
    hits: list[str] = []
    for block in blocks:
        stream.accept_waveform(16_000, block)
        while ks.is_ready(stream):
            ks.decode_streams([stream])
            result = ks.get_result(stream)
            if result:
                hits.append(result.strip().lower())
                ks.reset_stream(stream)
    return hits


def main() -> None:
    cases = {
        "hey_jarvis.wav": "hey jarvis",
        "hey_friday.wav": "hey friday",
        "chatter.wav": None,  # no wake word: must never hit
    }
    blocks = {name: load_blocks(FIXTURES / name) for name in cases}
    print(f"{'threshold':>9} {'score':>5} | " + " | ".join(f"{n:<14}" for n in cases))
    for threshold in (0.25, 0.20, 0.15, 0.10):
        for score in (1.0, 1.5):
            cells = []
            for name, expected in cases.items():
                hits = run(threshold, score, blocks[name])
                got = hits[0] if hits else "-"
                ok = (got == expected) if expected else (not hits)
                cells.append(f"{'PASS' if ok else 'FAIL'} {got[:10]}")
            print(f"{threshold:>9} {score:>5} | " + " | ".join(cells))


if __name__ == "__main__":
    main()
