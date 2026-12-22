"""RC tests: the wake gate (Rust-backed) and the session wiring.

The wake gate runs through rc.wake, which the enabled rust-anything block
dispatches to the gated Rust port (RUST_ANYTHING_MODE=old runs the Python
original for a comparison run).
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from rc import hearing  # noqa: E402
from rc.wakeword import DEFAULT_SCORE, DEFAULT_THRESHOLD, _setting  # noqa: E402
from rc.wake import request, wake_word  # noqa: E402
from rc.session import AWAKE_WINDOW, RCSession  # noqa: E402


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


class FlakyAgent:
    """An agent whose brain explodes on the first request only."""

    def __init__(self):
        self.seen = []
        self.calls = 0

    def run(self, user_input):
        self.seen.append(user_input)
        self.calls += 1
        if self.calls == 1:
            raise RuntimeError("brain exploded")
        return f"recovered: {user_input}"


def test_the_hinglish_flag_switches_the_recognizer_to_translate():
    """The lesson of the broken first run: plumbing without the flag is mute.

    `rc voice --hinglish` must set whisper's task itself — a config default
    of "transcribe" never becomes "translate" on its own, and nobody edits
    config.toml mid-conversation. The flag flips the default only; a task
    the user pinned keeps priority, and english runs never touch the task.
    """
    from rc.__main__ import _listen_task

    assert _listen_task({"listen": {}}, "hinglish") == "translate"
    assert _listen_task({"listen": {"task": "transcribe"}}, "hinglish") == "translate"
    assert _listen_task({"listen": {"task": "translate"}}, "hinglish") == "translate"
    assert _listen_task({"listen": {"task": "transcribe"}}, "english") == "transcribe"
    assert _listen_task({"listen": {}}, "english") == "transcribe"


def test_on_think_signals_only_a_real_brain_call():
    # The brain can take seconds; without a "working on it" signal the
    # silence after a successful wake reads exactly like a dead one.
    agent = RecordingAgent()
    said = []
    thoughts = []
    session = RCSession(agent, on_say=said.append,
                        on_think=lambda: thoughts.append("thinking"))
    # Asleep and junk sentences never reach the brain: no signal.
    assert session.hear_and_say("open the mail please") is False
    assert session.hear_and_say("thank you") is False
    assert thoughts == []
    # A waking request does: the signal fires before the agent runs.
    assert session.hear_and_say("rc open the mail") is True
    assert thoughts == ["thinking"]
    assert agent.seen == ["open the mail"]
    # The bare-name greeting needs no brain either.
    assert session.hear_and_say("hey rc") is True
    assert thoughts == ["thinking"]


def test_on_awake_signals_when_the_gate_opens():
    # The wake itself must be visible: until "thinking" fires, silence after
    # a successful wake reads exactly like a dead one.
    agent = RecordingAgent()
    awakes = []
    session = RCSession(agent, on_say=lambda text: None,
                        on_awake=awakes.append)
    # Asleep and junk sentences never open the gate: no signal.
    assert session.hear_and_say("open the mail please") is False
    assert session.hear_and_say("thank you") is False
    assert awakes == []
    # A waking request opens it, with the request as the payload.
    assert session.hear_and_say("rc open the mail") is True
    assert awakes == ["open the mail"]
    # The bare name greets: the signal carries the empty request.
    assert session.hear_and_say("hey rc") is True
    assert awakes == ["open the mail", ""]


def test_the_live_line_rewrites_itself(capsys):
    # The live transcript: one carriage-returned line per sentence, never a
    # screen of repeats — the jiwa island's live text, in a terminal.
    from rc.__main__ import _LiveLine

    live = _LiveLine()
    live.update("open the")
    live.update("open the")     # unchanged text prints nothing
    live.update("open the browser")
    live.done()                  # a finished sentence ends the line
    out = capsys.readouterr().out
    assert out.count("\n") == 1  # exactly one newline: the done()
    assert out.count("\r") == 2  # two updates, each rewriting the same line
    assert "open the browser" in out
    # After done(), the next sentence starts a fresh line.
    live.update("rc open youtube")
    live.done()
    out2 = capsys.readouterr().out
    assert out2.startswith("\r[rc] live: rc open youtube")


def test_brain_failure_becomes_a_spoken_error_not_a_crash():
    # The crash rc voice actually hit: the agent raised mid-reply and the
    # whole microphone loop died. A dead brain must become a spoken
    # apology — the traceback belongs on the terminal, not in the ear.
    agent = FlakyAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    assert session.hear_and_say("rc what is the capital of india") is True
    assert len(said) == 1
    assert "broke" in said[0].lower()
    # The loop survived: the very next sentence gets a real answer.
    assert session.hear_and_say("and its population") is True
    assert agent.seen == ["what is the capital of india", "and its population"]
    assert said[-1] == "recovered: and its population"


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


def test_wake_word_as_the_english_decoder_actually_spelled_it():
    # "hey, carvis opened a mail!" — what the default recognizer wrote for
    # a spoken "hey jarvis open the mail" whose J sounded hard; recorded by
    # the end-to-end test on real speech.
    assert wake_word("hey, carvis opened a mail!") == "awake"
    assert request("hey, carvis opened a mail!") == "opened a mail"
    # The spelling still needs its greeting, like every Iron Man name.
    assert wake_word("carvis") == "asleep"


def test_spotter_name_wakes_despite_misspelling():
    agent = RecordingAgent()
    said = []
    now = 4000.0
    session = RCSession(agent, on_say=said.append, clock=lambda: now)
    # The recognizer misspelled the name so badly the gate missed it, but
    # the audio spotter heard "hey jarvis": RC still wakes, and the whole
    # sentence is the request.
    assert session.hear_and_say("what time is it", heard_name="jarvis") is True
    assert agent.seen == ["what time is it"]
    assert said == ["did: what time is it"]
    # The wake opened the window: a follow-up without the spotter runs too.
    assert session.hear_and_say("and in utc") is True
    assert agent.seen == ["what time is it", "and in utc"]
    # Once the window has expired, the same sentence keeps RC asleep.
    now += AWAKE_WINDOW + 0.1
    assert session.hear_and_say("what time is it") is False
    assert len(agent.seen) == 2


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


# ---- recognizer junk (rc.hearing, the Jiwa `suspicious` rules) ----


def test_junk_whisper_catchphrases():
    # Whisper's classic hallucinations on room tone, in full only.
    assert hearing.is_junk("thank you")
    assert hearing.is_junk("Thanks for watching.")
    assert hearing.is_junk("you")
    assert hearing.is_junk("[Music]")
    assert hearing.is_junk("(applause)")
    assert hearing.is_junk("♪ jiwa jiwa jiwa")
    # The Hindi-set recognizer writes its own catchphrases.
    assert hearing.is_junk("धन्यवाद")
    # Empty is junk too.
    assert hearing.is_junk("   ")
    assert hearing.is_junk("")


def test_junk_word_loops():
    # A whole sentence of one word said four times is a decode loop.
    assert hearing.is_junk("blah blah blah blah")
    assert hearing.is_junk("आद आद आद आद")
    # Two or three repetitions can be real speech; they pass.
    assert not hearing.is_junk("no no no")
    assert not hearing.is_junk("okay okay open the mail")


def test_real_speech_is_never_junk():
    assert not hearing.is_junk("hey jarvis open the mail")
    assert not hearing.is_junk("ये जर्विस ब्राउज़र खोलो")
    assert not hearing.is_junk("what time is it")
    # Substrings never trip the catchphrase rules.
    assert not hearing.is_junk("open the thank you app")
    # The junk lines from the real debug run that carry structure pass:
    # they keep RC asleep only because they carry no wake word.
    assert not hearing.is_junk("अजि अख्छा याज़्ज़ा")
    assert not hearing.is_junk("अपन प्रप्रोग्स")


def test_session_drops_junk_without_touching_the_window():
    agent = RecordingAgent()
    said = []
    now = 1000.0
    session = RCSession(agent, on_say=said.append, clock=lambda: now)
    assert session.hear_and_say("hey rc") is True
    assert said == ["Yes?"]
    # Junk while the window is open: no agent call, no reply...
    assert session.hear_and_say("thank you") is False
    assert session.hear_and_say("blah blah blah blah") is False
    assert agent.seen == []
    # ...and the window was NOT extended: 30 s after the wake it is shut.
    now += AWAKE_WINDOW + 0.1
    assert session.hear_and_say("open the mail") is False
    assert agent.seen == []


def test_spotter_heard_name_beats_the_junk_filter():
    agent = RecordingAgent()
    said = []
    session = RCSession(agent, on_say=said.append)
    # The spotter heard a real keyword on raw audio; the recognizer wrote
    # a catchphrase next to it. The audio wins: RC answers.
    assert session.hear_and_say("thank you", heard_name="jarvis") is True
    assert agent.seen == ["thank you"]
    assert said == ["did: thank you"]


# ---- the time-based awake window ----


def test_awake_window_opens_and_expires():
    agent = RecordingAgent()
    said = []
    now = 2000.0

    def clock() -> float:
        return now

    session = RCSession(agent, on_say=said.append, clock=clock)
    # Bare name greets and opens the window.
    assert session.hear_and_say("hey rc") is True
    # A follow-up without the name, inside the window, reaches the agent...
    now += 5.0
    assert session.hear_and_say("open the mail") is True
    assert agent.seen == ["open the mail"]
    # ...and re-opens the window.
    now += AWAKE_WINDOW - 1.0
    assert session.hear_and_say("what time is it") is True
    assert agent.seen == ["open the mail", "what time is it"]
    # After the last accepted sentence + 30 s the window is shut.
    now += AWAKE_WINDOW + 0.1
    assert session.hear_and_say("open the mail") is False
    assert len(agent.seen) == 2


def test_waking_request_reopens_the_window_after_it_shut():
    agent = RecordingAgent()
    said = []
    now = 3000.0
    session = RCSession(agent, on_say=said.append, clock=lambda: now)
    now += 10 * AWAKE_WINDOW  # long silence
    assert session.hear_and_say("rc open the mail") is True
    now += 1.0
    assert session.hear_and_say("and read it") is True
    assert agent.seen == ["open the mail", "and read it"]


# ---- the spotter's tunables ----


def test_kws_settings_from_env(monkeypatch):
    monkeypatch.setenv("RC_KWS_THRESHOLD", "0.15")
    assert _setting("RC_KWS_THRESHOLD", DEFAULT_THRESHOLD) == 0.15
    monkeypatch.setenv("RC_KWS_SCORE", "0.9")
    assert _setting("RC_KWS_SCORE", DEFAULT_SCORE) == 0.9
    # Garbage, zero and out-of-range values fall back to the default.
    for bad in ("not-a-number", "", "0", "-3", "2"):
        monkeypatch.setenv("RC_KWS_THRESHOLD", bad)
        assert _setting("RC_KWS_THRESHOLD", DEFAULT_THRESHOLD) == DEFAULT_THRESHOLD
    monkeypatch.delenv("RC_KWS_THRESHOLD")
    assert _setting("RC_KWS_THRESHOLD", DEFAULT_THRESHOLD) == DEFAULT_THRESHOLD
    # The measured defaults are the documented ones.
    assert DEFAULT_THRESHOLD == 0.20
    assert DEFAULT_SCORE == 1.0
