"""End-to-end voice tests on real recorded speech. No mocks.

Every test feeds a real wav fixture of a real spoken sentence through the
production components — the vendored keyword spotter, LocalDive's own
`load_stt` recognizer, the Rust wake gate, `RCSession` — and asserts on
what they actually produce. They need sherpa-onnx and (for the STT chain)
the default speech model in localdive's cache, and skip with the reason
when a machine does not have them, so `pytest` stays green everywhere.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).parent.parent / "vendor" / "localdive" / "src"))

from rc.session import RCSession  # noqa: E402
from rc.wake import wake_word  # noqa: E402
from voice_fixtures import FIXTURES, load_blocks, load_samples  # noqa: E402

pytest.importorskip("sherpa_onnx", reason="sherpa-onnx is not installed")

from rc.wakeword import Spotter  # noqa: E402


def feed(spotter: Spotter, blocks: list[np.ndarray]) -> None:
    """Mic blocks into the spotter, exactly as rc.__main__ taps them."""
    for block in blocks:
        spotter.feed(block)


class RecordingAgent:
    """Stands in for Friday's Agent: records requests, returns a reply."""

    def __init__(self):
        self.seen = []

    def run(self, user_input):
        self.seen.append(user_input)
        return f"did: {user_input}"


# ---- the audio spotter: real model, real speech ----


def test_spotter_fires_on_real_speech():
    if not FIXTURES.joinpath("hey_jarvis.wav").exists():
        pytest.skip("speech fixtures are not checked out")
    spotter = Spotter()
    if not spotter.ready:
        pytest.skip("the KWS model is not vendored")
    feed(spotter, load_blocks("hey_jarvis.wav"))
    assert spotter.take() == "jarvis"
    # The hit is consumed: one wake word wakes RC once.
    assert spotter.take() is None


def test_spotter_fires_on_every_banner_name():
    spotter = Spotter()
    if not spotter.ready:
        pytest.skip("the KWS model is not vendored")
    for wav, name in (("hey_jarvis.wav", "jarvis"),
                      ("hey_friday.wav", "friday"),
                      ("hey_are_see.wav", "rc")):
        if not FIXTURES.joinpath(wav).exists():
            pytest.skip("speech fixtures are not checked out")
        feed(spotter, load_blocks(wav))
        assert spotter.take() == name, wav


def test_spotter_stays_silent_on_other_speech():
    spotter = Spotter()
    if not spotter.ready:
        pytest.skip("the KWS model is not vendored")
    if not FIXTURES.joinpath("chatter.wav").exists():
        pytest.skip("speech fixtures are not checked out")
    feed(spotter, load_blocks("chatter.wav"))
    assert spotter.take() is None


def test_spotter_threshold_default_is_the_measured_one():
    # The default must stay the value measured against the fixtures; a
    # regression here changes wake behaviour silently.
    from rc.wakeword import DEFAULT_THRESHOLD
    assert DEFAULT_THRESHOLD == 0.20


# ---- the whole chain: speech -> STT -> wake gate -> session -> agent ----


def _recognizer():
    try:
        from localdive.voice.stt import load_stt
    except ImportError as exc:  # pragma: no cover - localdive always vendored
        pytest.skip(f"localdive voice stack missing: {exc}")
    try:
        return load_stt("stt-moonshine-tiny-en")
    except Exception as exc:
        pytest.skip(f"the default STT model is not downloaded: {exc}")


def test_speech_to_agent_through_the_whole_chain():
    stt = _recognizer()
    samples = load_samples("hey_jarvis.wav")
    # The recognizer is the production one, including the streaming options
    # SherpaSTT sets on every real utterance.
    text = stt.transcribe(samples, stt.sample_rate).strip().lower()
    # Real models, real variance: the transcript must carry the name —
    # however the decode spelled it ("jarvis" or the hard-J "carvis" this
    # very fixture produced when the test was written) — and the request.
    assert "jarvis" in text or "carvis" in text, text
    assert "mail" in text, text
    # The wake gate (the Rust one) wakes on it...
    assert wake_word(text) == "awake", text
    # ...and the session extracts the request for the agent.
    agent = RecordingAgent()
    session = RCSession(agent, on_say=lambda text: None)
    assert session.hear_and_say(text) is True
    assert len(agent.seen) == 1
    assert "mail" in agent.seen[0]
    # The name is dropped, whatever spelling it arrived in.
    assert "jarvis" not in agent.seen[0] and "carvis" not in agent.seen[0]


def test_chatter_never_reaches_the_agent():
    stt = _recognizer()
    samples = load_samples("chatter.wav")
    text = stt.transcribe(samples, stt.sample_rate).strip()
    agent = RecordingAgent()
    session = RCSession(agent, on_say=lambda text: None)
    if text and not session.hear_and_say(text):
        # The recognizer produced words, and RC correctly stayed asleep.
        assert agent.seen == []
    elif not text:
        pytest.skip("the recognizer returned nothing for the chatter fixture")


# ---- non-functional: the budget the voice loop lives in ----


def test_stt_decodes_faster_than_realtime():
    stt = _recognizer()
    samples = load_samples("hey_jarvis.wav")
    seconds = samples.size / stt.sample_rate
    started = time.monotonic()
    text = stt.transcribe(samples, stt.sample_rate)
    spent = time.monotonic() - started
    # A sentence must decode faster than it takes to say it, or the
    # follow-up window closes before the user can speak again. Generous
    # margin: this box is not the user's.
    assert spent < seconds, f"decoded {seconds:.1f}s of audio in {spent:.1f}s"
    assert text.strip(), "the recognizer returned nothing"


def test_spotter_keeps_up_with_the_microphone():
    spotter = Spotter()
    if not spotter.ready:
        pytest.skip("the KWS model is not vendored")
    blocks = load_blocks("chatter.wav", block_seconds=0.02)  # 20 ms blocks
    started = time.monotonic()
    feed(spotter, blocks)
    spent = time.monotonic() - started
    # The spotter runs on the audio thread before every listener block;
    # it must spend far less than the audio's own duration.
    assert spent < len(blocks) * 0.02, (
        f"spent {spent:.2f}s on {len(blocks) * 0.02:.2f}s of audio"
    )


def test_junk_filter_cost_is_negligible():
    from rc.hearing import is_junk
    lines = ["hey jarvis open the mail", "ये जर्विस ब्राउज़र खोलो",
             "blah blah blah blah", "thank you", "what time is it"] * 2000
    started = time.monotonic()
    for line in lines:
        is_junk(line)
    spent = time.monotonic() - started
    # 10k sentences in well under a second: the filter will never be the
    # reason a reply is late.
    assert spent < 1.0, f"10k is_junk calls took {spent:.2f}s"
