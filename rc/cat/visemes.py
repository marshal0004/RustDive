"""The cat's mouth driven by the audio it is actually playing.

Re-derives the technique seen in Dexter's build: every output PCM block is
windowed and FFT'd, the energy is split into three bands (low / mid / high),
and band ratios plus loudness pick one of a few mouth shapes. A shape must
hold for a few hops before it is shown, so the mouth does not flicker.

Qt-free, so it is unit-testable anywhere numpy runs.
"""

from __future__ import annotations

import math

import numpy as np

HOP = 384
"""Samples between mouth updates."""
WINDOW = 512
"""The FFT window; the ring keeps the last WINDOW samples."""
RATE = 24_000
"""The sample rate the band edges are tuned for (rescaled for other rates)."""

# Band edges, in Hz, tuned on Dexter's numbers: below 900, 900..2600, above.
LOW_EDGE = 900.0
MID_EDGE = 2600.0

REST = 0
SMALL_OPEN = 1
ROUND = 2
WIDE = 3
GRIN = 4
BIG = 5

QUIET_RMS = 0.012
"""Quieter than this: the mouth rests, whatever the bands say."""
HOLDS = 4
"""A new shape must win this many hops in a row before it is shown."""


def _hann(size: int) -> np.ndarray:
    return 0.5 - 0.5 * np.cos(2.0 * math.pi * np.arange(size) / (size - 1))


class VisemeClassifier:
    """Feed every played block; read `shape` and `level` before each repaint."""

    def __init__(self) -> None:
        self._ring = np.zeros(WINDOW, dtype=np.float32)
        self._at = 0
        self._hops = 0
        self._candidate = REST
        self._shown = REST
        self._held = 0
        self.shape = REST
        """The mouth shape to draw, one of the REST..BIG constants."""
        self.level = 0.0
        """0..1 how loud the voice is right now (smoothed)."""

    def feed(self, block: np.ndarray, rate: int) -> None:
        """One played PCM block (float or int16, any length) arrives."""
        data = np.asarray(block, dtype=np.float32).ravel()
        if data.dtype == np.float64:  # keep float math in float32
            data = data.astype(np.float32)
        for start in range(0, len(data), HOP):
            hop = data[start : start + HOP]
            self._push(hop, rate)

    def _push(self, hop: np.ndarray, rate: int) -> None:
        self._ring = np.roll(self._ring, -len(hop))
        self._ring[-len(hop) :] = hop
        self._hops += 1

        windowed = self._ring * _hann(WINDOW)
        rms = float(np.sqrt(np.mean(windowed**2)))
        self.level += (min(1.0, rms * 8.0) - self.level) * 0.4

        spectrum = np.fft.rfft(windowed)
        power = (spectrum.real**2 + spectrum.imag**2)[1:]
        bin_hz = rate / WINDOW
        low_cut = int(LOW_EDGE / bin_hz)
        mid_cut = int(MID_EDGE / bin_hz)
        low = float(np.sum(power[:low_cut]))
        mid = float(np.sum(power[low_cut:mid_cut]))
        high = float(np.sum(power[mid_cut:]))
        total = low + mid + high or 1.0

        shape = self._classify(rms, low / total, mid / total, high / total)
        if shape != self._candidate:
            self._candidate = shape
            self._held = 0
        else:
            self._held += 1
            if self._held >= HOLDS and shape != self._shown:
                self._shown = shape
                self.shape = shape

    @staticmethod
    def _classify(rms: float, low: float, mid: float, high: float) -> int:
        """Band ratios -> one mouth shape. Mirrors Dexter's thresholds."""
        if rms <= QUIET_RMS:
            return REST
        if high > 0.30:
            return GRIN          # hissy sounds: the mouth pulls wide
        if rms < 0.04:
            return SMALL_OPEN    # quiet syllable: barely open
        if mid > 0.22:
            return ROUND         # vowels like 'o': round opening
        if low > 0.93 and rms < 0.09:
            return WIDE          # deep and soft: relaxed wide
        return BIG               # everything else: fully open talking
