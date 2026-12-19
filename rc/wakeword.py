"""The audio wake word: hear "hey jarvis" / "hey friday" / "hey rc" in the
microphone stream itself, before any transcription.

The transcript gate in `rc.wake` stays: it is the fallback when the KWS
model is missing, and it still parses the request out of the waking
sentence. This layer adds two things it cannot do:

- zero-latency names: the Iron Man names fire on raw audio, so "hey
  jarvis, open the mail" wakes RC even when the recognizer spells the
  name so oddly that the text gate would miss it;
- hearing while busy: `feed` runs on the microphone thread (tapped in
  `rc.cat.app`), so a wake word barks RC out of its own reply.

The keyword spotting is sherpa-onnx's open-vocabulary Zipformer
(vendor/kws-model, Apache-2.0): keywords are plain BPE text, so adding a
name is one line in keywords.txt, no training involved. Feed it mono
float32 blocks at 16 kHz — exactly what LocalDive's Microphone hands out.

Nothing here is required: without sherpa_onnx, the model directory, or
with RC_NO_KWS=1, `Spotter()` is inert and behaves like a no-op.
"""

from __future__ import annotations

import os
import threading
from pathlib import Path

_MODEL_DIR = Path(os.environ.get("RC_KWS_MODEL") or
                  Path(__file__).parent.parent / "vendor" / "kws-model")
"""The spotter's models. RC_KWS_MODEL points somewhere else if needed."""

# The keyword -> the name RC answers to. The phrases must match the
# tokens in keywords.txt (generated with sherpa-onnx text2token).
NAMES = {"hey jarvis": "jarvis", "hey friday": "friday", "hey rc": "rc"}


class Spotter:
    """A thread-safe keyword spotter fed with microphone blocks.

    `feed` is safe to call from the audio thread; `hit` from anywhere.
    Both are no-ops until `ready` is True, so a missing model never
    disturbs the voice loop that calls them.
    """

    def __init__(self) -> None:
        self._ks = None
        self._stream = None
        self._lock = threading.Lock()
        self._name = ""
        self._armed = False
        if os.environ.get("RC_NO_KWS"):
            return
        self._load()

    # ---- lifecycle ----

    def _load(self) -> None:
        try:
            import sherpa_onnx
        except ImportError:
            return
        files = {
            part: _MODEL_DIR / name
            for part, name in {
                "encoder": "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
                "decoder": "decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
                "joiner": "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx",
            }.items()
        }
        if not all(path.exists() for path in files.values()):
            return
        if not (_MODEL_DIR / "tokens.txt").exists() or not (_MODEL_DIR / "keywords.txt").exists():
            return
        try:
            self._ks = sherpa_onnx.KeywordSpotter(
                encoder=str(files["encoder"]),
                decoder=str(files["decoder"]),
                joiner=str(files["joiner"]),
                tokens=str(_MODEL_DIR / "tokens.txt"),
                num_threads=1,
                keywords_file=str(_MODEL_DIR / "keywords.txt"),
                provider="cpu",
            )
            self._stream = self._ks.create_stream()
        except Exception:
            self._ks = None  # a broken model is silence, never a crash

    # ---- the audio thread side ----

    def feed(self, block) -> None:
        """One microphone block (float32 mono 16 kHz). Records a wake hit."""
        if self._ks is None:
            return
        try:
            self._stream.accept_waveform(16_000, block)
            while self._ks.is_ready(self._stream):
                self._ks.decode_streams([self._stream])
                result = self._ks.get_result(self._stream)
                if result:
                    name = NAMES.get(result.strip().lower())
                    if name:
                        with self._lock:
                            self._name = name
                            self._armed = True
                    self._ks.reset_stream(self._stream)
        except Exception:
            pass  # spotting is a bonus on top of the text gate; keep the mic alive

    # ---- the session side ----

    @property
    def ready(self) -> bool:
        """Whether the spotter is live (models loaded, not disabled)."""
        return self._ks is not None

    def take(self) -> str | None:
        """The wake name heard since the last call, or None.

        Clears the hit, so one spoken wake word wakes RC once.
        """
        with self._lock:
            if not self._armed:
                return None
            self._armed = False
            return self._name
