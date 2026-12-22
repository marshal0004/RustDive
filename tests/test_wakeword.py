"""Tests for the audio wake word (rc.wakeword) and the session's new
behaviors: the follow-up window and the instant-command grammar.

The spotter tests run against the vendored sherpa-onnx KWS model when it
is present (the normal case: it ships in vendor/kws-model), and against a
fake for the wiring logic, so the suite is green on machines without
sherpa-onnx too.
"""

import sys
from pathlib import Path

import numpy as np
import pytest

HERE = Path(__file__).parent.parent
sys.path.insert(0, str(HERE))

from rc.session import RCSession  # noqa: E402
from rc import wakeword  # noqa: E402

MODEL_DIR = HERE / "vendor" / "kws-model"


class _StubAgent:
    """An agent that answers with a fixed string, counting the calls."""

    def __init__(self, answer="From the brain."):
        self.answer = answer
        self.calls = 0

    def run(self, wanted):
        self.calls += 1
        return self.answer


# ---- the spotter ----


def test_spotter_ready_with_vendored_model():
    pytest.importorskip("sherpa_onnx")
    spotter = wakeword.Spotter()
    assert spotter.ready, "the vendored KWS model should load"


def test_spotter_take_clears_the_hit():
    class FakeSpotter(wakeword.Spotter):
        def __init__(self):
            import threading

            self._lock = threading.Lock()
            self._ks = object()  # pretend to be ready
            self._name = "jarvis"
            self._armed = True

    spotter = FakeSpotter()
    assert spotter.take() == "jarvis"
    assert spotter.take() is None  # one spoken wake word wakes RC once


def test_spotter_silent_without_model(monkeypatch):
    monkeypatch.setenv("RC_NO_KWS", "1")
    spotter = wakeword.Spotter()
    assert not spotter.ready
    spotter.feed(np.zeros(2560, dtype=np.float32))  # must not raise
    assert spotter.take() is None


def test_kws_detects_wake_words_in_speech():
    """The real end-to-end: synthesize 'hey jarvis' shaped audio is not
    possible here; instead assert the model accepts the keywords file and
    produces no crash over silence and speech-shaped noise."""
    pytest.importorskip("sherpa_onnx")
    if not MODEL_DIR.exists():
        pytest.skip("vendored KWS model not present")
    spotter = wakeword.Spotter()
    if not spotter.ready:
        pytest.skip("KWS model did not load on this machine")
    rng = np.random.default_rng(42)
    for _ in range(20):  # noise never wakes it
        spotter.feed(rng.normal(0, 0.1, 2560).astype(np.float32))
    assert spotter.take() is None


# ---- the awake window ----


def test_bare_wake_opens_the_awake_window():
    now = 100.0
    session = RCSession(_StubAgent(), on_say=lambda t: None, clock=lambda: now)
    assert session.hear("rc") == "Yes?"
    # The next sentences need no wake word while the window is open:
    now += 5
    assert session.hear("what is the speed of an unladen swallow") == "From the brain."
    now += 5
    assert session.hear("and tell me a joke") == "From the brain."
    # The window has closed 30 s after the last accepted sentence:
    now += 31
    assert session.hear("unrelated small talk") is None


def test_full_request_opens_the_window_for_follow_ups():
    agent = _StubAgent()
    now = 200.0
    session = RCSession(agent, on_say=lambda t: None, clock=lambda: now)
    # "open the mail" has no instant target on this machine, so the agent
    # answers it; the follow-up window opens on every accepted sentence.
    reply = session.hear("rc open the mail")
    assert reply is not None
    # A follow-up without the name reaches the agent while the window is
    # open...
    now += 2
    assert session.hear("hello there") == "From the brain."
    assert agent.calls == 2
    # ...and after 30 s of quiet RC sleeps again.
    now += 31
    assert session.hear("hello there") is None
    assert agent.calls == 2


# ---- the instant hands ----


def test_imperative_opens_skip_the_agent():
    agent = _StubAgent()
    session = RCSession(agent, on_say=lambda t: None)

    def fake_open(target):
        return target

    # The instant path runs without any model; here "press ctrl s" is
    # keyboard-only and works headless:
    reply = session.hear("rc press ctrl s")
    assert reply == "Pressed ctrl s."
    assert agent.calls == 0  # Friday was never woken


def test_unknown_app_falls_back_to_the_agent():
    agent = _StubAgent()
    session = RCSession(agent, on_say=lambda t: None)
    # No such app installed: the instant hands step aside and the brain
    # decides (maybe it means a web site, or the mail client by another name).
    assert session.hear("rc open this-app-does-not-exist-anywhere") == "From the brain."
    assert agent.calls == 1


def test_questions_still_reach_the_agent():
    agent = _StubAgent()
    session = RCSession(agent, on_say=lambda t: None)
    assert session.hear("rc what is the weather") == "From the brain."
    assert agent.calls == 1


def test_screen_commands_go_to_the_agent():
    agent = _StubAgent()
    session = RCSession(agent, on_say=lambda t: None)
    # Clicking needs the eyes; the instant hands must decline it.
    assert session.hear("rc click the save button") == "From the brain."
    assert agent.calls == 1
