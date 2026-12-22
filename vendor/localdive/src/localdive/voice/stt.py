"""Speech recognition through sherpa-onnx."""

from __future__ import annotations

import time
from collections.abc import Mapping
from pathlib import Path
from typing import Protocol

import httpx
import numpy as np
import sherpa_onnx

from localdive.voice.models import DEFAULT_STT, ModelInfo, Progress, ensure_model, get

SAMPLE_RATE = 16_000
PARTIAL_INTERVAL = 0.6

WHISPER_STREAM_OPTIONS = {"max_tokens_per_second": "32", "max_context_tokens": "440"}
"""Decoding limits handed to every whisper stream.

sherpa-onnx stops a whisper decode at 6 tokens per second of audio by default,
which suits English but not languages like Hindi, where each syllable is its own
token and a spoken sentence needs several times more. With the default a Hindi
command is cut off mid-word (sherpa-onnx logs "the decode stopped at the token
limit"), so the brain never sees the whole request."""


class STTError(RuntimeError):
    """A recognizer could not be built or decoding failed."""


def _pick(model_dir: Path, pattern: str) -> Path:
    matches = sorted(p for p in model_dir.glob(pattern) if p.is_file())
    if not matches:
        raise STTError(f"{model_dir}: no file matches {pattern}")
    quantized = [p for p in matches if ".int8." in p.name]
    return (quantized or matches)[0]


def build_recognizer(
    info: ModelInfo, model_dir: Path, *, num_threads: int = 1, language: str = "auto",
    task: str = "transcribe",
) -> object:
    """Create the sherpa-onnx recognizer for a registry entry.

    language is the recognition language of models that support one; "auto" detects it
    per sentence, a code like "hi" skips the detection and starts decoding sooner.
    task is the whisper job: "transcribe" writes the speech in its own language,
    "translate" writes it in English whatever was spoken — Hindi commands arrive
    as English text in one decode, with no second model or pass. The task of any
    other engine is fixed by the engine itself, so it is read here but not used.
    """
    if task not in ("transcribe", "translate"):
        raise STTError(f"{task!r} is not a whisper task; use 'transcribe' or 'translate'")
    if info.engine not in ("moonshine_v2", "moonshine", "sense_voice", "whisper", "gigaam_v4"):
        raise STTError(f"{info.key}: unknown STT engine {info.engine!r}")
    tokens = str(_pick(model_dir, "*tokens.txt"))
    if info.engine == "gigaam_v4":
        return sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=str(_pick(model_dir, "encoder.int8.onnx")),
            decoder=str(_pick(model_dir, "decoder.onnx")),
            joiner=str(_pick(model_dir, "joiner.onnx")),
            tokens=tokens,
            model_type="nemo_transducer",
            feature_dim=64,
            sample_rate=SAMPLE_RATE,
            num_threads=num_threads,
        )
    if info.engine == "moonshine_v2":
        loader = getattr(sherpa_onnx.OfflineRecognizer, "from_moonshine_v2", None)
        if loader is None:
            raise STTError(
                f"{info.key} needs sherpa-onnx 1.13 or newer, run pip install -U sherpa-onnx"
            )
        return loader(
            encoder=str(_pick(model_dir, "encoder_model.*")),
            decoder=str(_pick(model_dir, "decoder_model_merged.*")),
            tokens=tokens,
            num_threads=num_threads,
        )
    if info.engine == "moonshine":
        return sherpa_onnx.OfflineRecognizer.from_moonshine(
            preprocessor=str(_pick(model_dir, "preprocess*.onnx")),
            encoder=str(_pick(model_dir, "encode*.onnx")),
            uncached_decoder=str(_pick(model_dir, "uncached_decode*.onnx")),
            cached_decoder=str(_pick(model_dir, "cached_decode*.onnx")),
            tokens=tokens,
            num_threads=num_threads,
        )
    if info.engine == "whisper":
        # Whisper has no "auto" code; sherpa-onnx detects the language when it is empty.
        # A translate task writes English whatever the spoken language, so there is
        # nothing for the language detection to decide — leave it to sherpa-onnx.
        translating = task == "translate"
        return sherpa_onnx.OfflineRecognizer.from_whisper(
            encoder=str(_pick(model_dir, "*encoder*.onnx")),
            decoder=str(_pick(model_dir, "*decoder*.onnx")),
            tokens=tokens,
            language=(
                "" if translating or not language or language == "auto"
                else language
            ),
            task=task,
            num_threads=num_threads,
        )
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(_pick(model_dir, "model*.onnx")),
        tokens=tokens,
        num_threads=num_threads,
        language="auto",
        use_itn=True,
    )


class Utterance(Protocol):
    """One sentence of the user while it is spoken."""

    def feed(self, samples: np.ndarray) -> str:
        """Add 16 kHz audio and return the text so far, which may lag behind."""
        ...

    def text(self) -> str:
        """The text of all audio so far. More audio may follow."""
        ...


class SherpaSTT:
    """Implements the STT protocol on top of a sherpa-onnx OfflineRecognizer.

    partial_interval is the new audio in seconds between two texts of an unfinished sentence.
    """

    def __init__(
        self,
        recognizer: object,
        sample_rate: int = SAMPLE_RATE,
        partial_interval: float = PARTIAL_INTERVAL,
        stream_options: Mapping[str, str] | None = None,
    ) -> None:
        self._recognizer = recognizer
        self.sample_rate = sample_rate
        self.partial_interval = partial_interval
        self._stream_options = dict(stream_options or {})

    def begin(self) -> Utterance:
        return _WholeUtterance(self)

    def transcribe(self, audio: np.ndarray, sample_rate: int) -> str:
        samples = np.asarray(audio, dtype=np.float32).reshape(-1)
        if samples.size == 0:
            return ""
        try:
            stream = self._recognizer.create_stream()  # type: ignore[attr-defined]
            set_option = getattr(stream, "set_option", None)
            for key, value in self._stream_options.items():
                if set_option is not None:  # a sherpa-onnx without per-stream options
                    set_option(key, value)
            stream.accept_waveform(sample_rate, samples)
            self._recognizer.decode_stream(stream)  # type: ignore[attr-defined]
            return str(getattr(stream.result, "text", "") or "").strip()
        except Exception as exc:
            raise STTError(f"transcription failed: {exc}") from exc


class _WholeUtterance:
    """Decodes all audio again for every new text, for models that cannot stream."""

    def __init__(self, recognizer: SherpaSTT) -> None:
        self._recognizer = recognizer
        self._audio: list[np.ndarray] = []
        self._new = 0
        self._text = ""
        self._cost = 0.0

    def feed(self, samples: np.ndarray) -> str:
        self._audio.append(samples)
        self._new += samples.size
        # A slow computer shows fewer partial texts and spends at most a third of its time here.
        if self._new >= SAMPLE_RATE * max(self._recognizer.partial_interval, 2 * self._cost):
            self._decode()
        return self._text

    def text(self) -> str:
        if self._new:
            self._decode()
        return self._text

    def _decode(self) -> None:
        self._new = 0
        started = time.monotonic()
        self._text = self._recognizer.transcribe(np.concatenate(self._audio), SAMPLE_RATE)
        self._cost = time.monotonic() - started


def load_stt(
    key: str = DEFAULT_STT,
    *,
    cache: Path | None = None,
    num_threads: int = 1,
    partial_interval: float = PARTIAL_INTERVAL,
    language: str = "auto",
    task: str = "transcribe",
    progress: Progress | None = None,
    client: httpx.Client | None = None,
) -> SherpaSTT:
    """Download (when needed), load and return a recognizer from the registry.

    task = "translate" makes a whisper recognizer write English whatever was
    spoken: Hindi commands reach the agent in English, in the single decode.
    """
    info = get(key)
    if info.kind != "stt":
        raise STTError(f"{key} is a {info.kind} model, expected stt")
    model_dir = ensure_model(key, cache=cache, progress=progress, client=client)
    recognizer = build_recognizer(
        info, model_dir, num_threads=num_threads, language=language, task=task
    )
    # Whisper's default token limits truncate non-English languages mid-word.
    options = WHISPER_STREAM_OPTIONS if info.engine == "whisper" else None
    return SherpaSTT(recognizer, partial_interval=partial_interval, stream_options=options)
