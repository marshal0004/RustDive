"""RC tests: the wake gate (Rust-backed) and the session wiring.

The wake gate runs through rc.wake, which the enabled rust-anything block
dispatches to the gated Rust port (RUST_ANYTHING_MODE=old runs the Python
original for a comparison run).
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from rc.wake import request, wake_word  # noqa: E402
from rc.session import RCSession  # noqa: E402


class RecordingAgent:
    """Stands in for Friday's Agent: records requests, returns canned replies."""

    def __init__(self):
        self.seen = []

    def run(self, user_input):
        self.seen.append(user_input)
        return f"did: {user_input}"


class FridayLikeAgent:
    """Mimics Friday's real Agent.run: a generator of events, final one last."""

    def __init__(self):
        self.seen = []

    def run(self, user_input):
        self.seen.append(user_input)
        yield {"type": "plan", "tasks": []}
        yield {"type": "task_start", "task": {}}
        yield {"type": "done", "content": f"friday did: {user_input}", "final": True}


def test_session_consumes_fridays_event_stream():
    agent = FridayLikeAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    assert session.hear_and_say("rc open the mail") is True
    assert agent.seen == ["open the mail"]
    assert said == ["friday did: open the mail"]


def test_wake_word_addresses_rc():
    assert wake_word("rc open the mail") == "awake"
    assert wake_word("hey rc what time is it") == "awake"
    assert wake_word("r c clear the screen") == "awake"
    assert wake_word("are see wake up") == "awake"
    # Recognizers punctuate the name; the punctuation is not part of it.
    assert wake_word("hey rc, what time is it?") == "awake"
    assert wake_word("so, ok rc, open firefox") == "awake"


def test_wake_word_addresses_rc_in_hindi():
    # A recognizer set to Hindi writes the spoken name in Devanagari,
    # never as Latin "rc" — the gate must know both scripts.
    assert wake_word("आरसी ब्राउज़र खोलो") == "awake"
    assert wake_word("आर सी मेरा कंप्यूटर बंद करो") == "awake"
    assert wake_word("अर्जी एक गाना बजाओ") == "awake"
    assert wake_word("अरे आरसी ब्राउज़र खोलो।") == "awake"
    assert wake_word("हे आरसी क्या समय हुआ") == "awake"
    assert wake_word("ब्राउज़र खोलो") == "asleep"


def test_wake_word_ignores_other_speech():
    assert wake_word("open the mail please") == "asleep"
    assert wake_word("what time is it") == "asleep"
    assert wake_word("") == "asleep"
    # Naming RC anywhere wakes it, like every voice assistant: a mention is a call.
    assert wake_word("the archive needs rc tools") == "awake"


def test_wake_word_addresses_rc_as_iron_man():
    # "hey jarvis" / "hey friday" wake RC in the transcript too — the
    # banner promises them, and a recognizer set to Hindi writes them in
    # Devanagari (हे जार्विस), which the audio spotter cannot hear.
    assert wake_word("hey jarvis open the mail") == "awake"
    assert wake_word("hey friday what time is it") == "awake"
    assert wake_word("ok jarvis stop") == "awake"
    assert wake_word("हे जार्विस ब्राउज़र खोलो") == "awake"
    assert wake_word("हे फ्राइडे क्या समय हुआ") == "awake"
    # The Iron Man names need the greeting: a bare "friday" is a weekday.
    assert wake_word("see you on friday") == "asleep"
    assert request("hey jarvis open the mail") == "open the mail"
    assert request("हे जार्विस ब्राउज़र खोलो") == "ब्राउज़र खोलो"


def test_wake_word_as_the_hindi_decoder_actually_spelled_it():
    # Sentences a Hindi-decoding Whisper produced for spoken "hey jarvis"
    # in a real `rc voice --debug` run: the schwa-deleted spelling (जर्विस,
    # never जार्विस), the greeting written "ये", and the greeting fused
    # into the name as one word. The gate must wake on all of them.
    assert wake_word("ये जर्विस") == "awake"
    assert wake_word("एजर्विस") == "awake"
    assert wake_word("ये जर्विस ब्राउज़र खोलो") == "awake"
    assert request("ये जर्विस ब्राउज़र खोलो") == "ब्राउज़र खोलो"
    # The chatter around the wake word stays asleep.
    assert wake_word("अजि अख्छा याज़़्ा") == "asleep"
    assert wake_word("आद आद अद अद") == "asleep"
    assert wake_word("अर्ची अर्ची") == "asleep"


def test_spotter_name_wakes_despite_misspelling():
    agent = RecordingAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    # The recognizer misspelled the name so badly the gate missed it, but
    # the audio spotter heard "hey jarvis": RC still wakes, and the whole
    # sentence is the request.
    assert session.hear_and_say("what time is it", heard_name="jarvis") is True
    assert agent.seen == ["what time is it"]
    assert said == ["did: what time is it"]
    # Without the spotter the same sentence keeps RC asleep.
    assert session.hear_and_say("what time is it") is False


def test_request_extracts_the_command():
    assert request("rc open the mail") == "open the mail"
    assert request("hey rc what time is it") == "what time is it"
    assert request("open the mail please") is None
    assert request("rc, open the mail") == "open the mail"
    assert request("आरसी ब्राउज़र खोलो") == "ब्राउज़र खोलो"
    assert request("अरे आरसी ब्राउज़र खोलो।") == "ब्राउज़र खोलो"


def test_wake_only_greets():
    # A bare name greets; a wake command greets too.
    assert request("rc wake up") == ""
    assert request("rc you there") == ""


def test_session_sleeps_through_unrelated_sentences():
    agent = RecordingAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    assert session.hear_and_say("open the mail please") is False
    assert agent.seen == []
    assert said == []


def test_session_answers_waking_request():
    agent = RecordingAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    assert session.hear_and_say("rc open the mail") is True
    assert agent.seen == ["open the mail"]
    assert said == ["did: open the mail"]


def test_session_greets_on_bare_name():
    agent = RecordingAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    assert session.hear_and_say("hey rc") is True
    assert agent.seen == []
    assert said == ["Yes?"]


def test_kill_switch_runs_original():
    """RUST_ANYTHING_MODE=old must fall back to the Python original."""
    import importlib
    import os

    was = os.environ.get("RUST_ANYTHING_MODE")
    try:
        os.environ["RUST_ANYTHING_MODE"] = "old"
        # The mode is read inside each call by the enable block.
        assert wake_word("rc open the mail") == "awake"
        assert request("rc open the mail") == "open the mail"
    finally:
        if was is None:
            os.environ.pop("RUST_ANYTHING_MODE", None)
        else:
            os.environ[was] = os.environ.get("RUST_ANYTHING_MODE", "")
    importlib.reload(sys.modules["rc.wake"])
