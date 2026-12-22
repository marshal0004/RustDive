"""Loads the recorded speech fixtures as the microphone delivers audio.

The wavs in tests/fixtures are real synthesized speech (generated with a
TTS voice, 24 kHz mono 16-bit) of the exact sentences RC must handle. The
loader turns them into what LocalDive's Microphone hands the voice loop:
mono float32 blocks at 16 kHz — a real resample, not a decimation.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

FIXTURES = Path(__file__).parent / "fixtures"


def load_blocks(name: str, block_seconds: float = 0.1) -> list[np.ndarray]:
    """One fixture wav as 16 kHz mono float32 blocks, like the Microphone."""
    with wave.open(str(FIXTURES / name)) as handle:
        rate = handle.getframerate()
        raw = handle.readframes(handle.getnframes())
        if handle.getsampwidth() != 2 or handle.getnchannels() != 1:
            raise ValueError(f"{name}: fixtures must be mono 16-bit wavs")
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if rate != 16_000:
        target = int(len(samples) * 16_000 / rate)
        samples = np.interp(
            np.linspace(0, len(samples) - 1, target), np.arange(len(samples)), samples
        ).astype(np.float32)
    size = int(16_000 * block_seconds)
    return [samples[i:i + size] for i in range(0, len(samples), size)]


def load_samples(name: str) -> np.ndarray:
    """One fixture wav as a single 16 kHz float32 array."""
    blocks = load_blocks(name)
    return np.concatenate(blocks)
