"""RC's session loop: LocalDive's voice hands around Friday's brain.

One microphone, one speaker, one wake word. A finished sentence from
LocalDive's listener goes through the Rust wake gate (`rc.wake`); when it
addresses RC, the request runs through Friday's agent (persona, memory,
tools), and LocalDive's instant command grammar executes anything that is
plainly imperative ("open firefox", "search youtube for cats") with no
model at all. Friday speaks the answer; the echo filter keeps its own
voice out of the next sentence. A waking sentence keeps RC awake for
AWAKE_WINDOW seconds of follow-ups that need no name; recognizer junk
(rc.hearing) never reaches the agent at all.
"""

from __future__ import annotations

import sys
import time
import traceback
from collections.abc import Callable

from rc import hearing, wake

AWAKE_WINDOW = 30.0
"""Seconds a waking sentence keeps RC listening for follow-ups without the
name — the same window Jiwa gives (30 s), and unlike a sentence count it
survives a slow answer or a long dictation. Every accepted sentence
re-opens it; junk never does."""


class RCSession:
    """Wires the three parts together; the caller drives it per sentence."""

    def __init__(self, agent, *, on_say: Callable[[str], None],
                 on_think: Callable[[], None] | None = None,
                 on_awake: Callable[[str], None] | None = None,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self._agent = agent          # Friday's Agent (persona, memory, tools)
        self._on_say = on_say        # LocalDive's voice output (TTS)
        self._on_think = on_think or (lambda: None)  # "working on it" signal
        self._on_awake = on_awake or (lambda request: None)  # "the gate opened" signal
        self._clock = clock          # injectable for tests; monotonic in prod
        self._awake_until = 0.0      # monotonic deadline of the awake window
        # LocalDive's source sits on sys.path for the instant-command grammar.
        if _localdive_src() not in sys.path:
            sys.path.insert(0, _localdive_src())

    def hear(self, transcript: str, heard_name: str | None = None) -> str | None:
        """One finished sentence from the microphone. Returns RC's reply.

        heard_name is the audio spotter's verdict ("jarvis", "friday",
        "rc"): a name it heard wakes RC even when the recognizer misspelled
        it in the transcript. A spotter hit also overrides the junk filter:
        the raw audio carried a real keyword, whatever gibberish the
        recognizer wrote next to it.
        """
        if heard_name is None and hearing.is_junk(transcript):
            return None
        state = wake.wake_word(transcript)
        if state == "asleep" and self._clock() >= self._awake_until and heard_name is None:
            return None
        wanted = wake.request(transcript)
        if wanted is None:
            # No name in the text — the awake window is open, or the
            # spotter heard the name the recognizer misspelled: the whole
            # sentence is the request.
            wanted = transcript.strip()
        # The gate opened: every caller can now say so — silence after a
        # wake reads exactly like a dead one until the thinking sign fires.
        self._on_awake(wanted if wanted else "")
        if wanted == "" or wanted is None:
            # "RC!" on its own: greet and open the awake window.
            self._awake_until = self._clock() + AWAKE_WINDOW
            return "Yes?"
        # A real request: answer it and keep listening for follow-ups.
        self._awake_until = self._clock() + AWAKE_WINDOW
        done = self._instant(wanted)
        if done is not None:
            return done
        # The brain can take a while (model load, long prompts); say so
        # now, or the silence after a successful wake reads as a dead one.
        self._on_think()
        try:
            reply = self._final_reply(self._agent.run(wanted))
        except Exception:
            # A dead brain must not kill the microphone loop: RC says a
            # short apology and keeps listening, and the traceback goes to
            # the terminal where it can actually be read.
            traceback.print_exc()
            return "Sorry, thinking that through broke something. The terminal has the details."
        self._flush_memory()
        return reply

    # ---- the fast hands: imperative sentences, no model ----

    def _instant(self, wanted: str) -> str | None:
        """Run plainly imperative sentences with LocalDive's grammar.

        Only commands that touch nothing on the screen are taken: opening
        apps, sites and paths, and key shortcuts. Anything the parser says
        that needs the screen (click, type into, scroll) belongs to the
        model-driven decide/act stack and is left to Friday's tools.
        """
        try:
            from localdive.agent.commands import parse
        except Exception:
            return None
        try:
            commands = parse(wanted)
        except Exception:
            return None
        if not commands:
            return None
        from localdive.actions.apps import open_target
        from localdive.agent.commands import Command

        said = []
        for command in commands:
            try:
                words = self._words(command, open_target)
            except FileNotFoundError:
                return None  # no such app here: let the agent reason about it
            except Exception:
                return None  # anything odd: leave the whole request to Friday
            if words is None:
                return None  # a screen command: leave the whole request to Friday
            said.append(words)
        return " ".join(said) if said else None

    @staticmethod
    def _words(command, open_target) -> str | None:
        """The spoken result of one instant command, or None to decline."""
        if command.action == "open":
            if not command.target:
                return None
            open_target(command.target)
            return f"Opened {command.target}."
        if command.action == "goto":
            if not command.target:
                return None
            open_target(command.target)
            return f"Went to {command.target}."
        if command.action == "press" and command.keys:
            _press_keys(command.keys)
            return f"Pressed {' '.join(command.keys)}."
        return None  # click, type, scroll and friends need the eyes

    def _flush_memory(self) -> None:
        """Friday's desktop server persists memory after each request; RC must
        too, or everything it remembered dies with the process."""
        try:
            from core.memory import get_memory_manager

            get_memory_manager().run_maintenance()
        except Exception:
            pass  # memory is a bonus; it must never break a reply

    @staticmethod
    def _final_reply(answer) -> str:
        """Friday's Agent.run is a generator of event dicts ending in a
        'done' event; plain-string answers (tests, other agents) pass
        through unchanged."""
        if isinstance(answer, str):
            return answer
        final = "Done."
        for event in answer:
            if isinstance(event, dict) and event.get("final"):
                final = event.get("content", "") or final
        return final

    def say(self, text: str) -> None:
        self._on_say(text)

    def hear_and_say(self, transcript: str, heard_name: str | None = None) -> bool:
        """Convenience: hear, run, speak. Returns whether RC answered."""
        reply = self.hear(transcript, heard_name=heard_name)
        if reply is None:
            return False
        self.say(reply)
        return True


def _press_keys(keys) -> None:
    """A global shortcut, via pynput when it is available (a real desktop),
    falling back to a shell `ydotool`-style best effort."""
    try:
        from pynput import keyboard

        combo = [k.lower() for k in keys]
        with keyboard.Controller() as controller:
            for key in combo[:-1]:
                controller.press(getattr(keyboard.Key, key, None) or key)
            controller.press(combo[-1])
            controller.release(combo[-1])
            for key in reversed(combo[:-1]):
                controller.release(getattr(keyboard.Key, key, None) or key)
    except Exception:
        # Headless or no pynput: the environment simply has no keyboard hook.
        pass


def _localdive_src() -> str:
    import os

    here = os.path.dirname(os.path.abspath(__file__))
    return os.environ.get("RC_LOCALDIVE_PATH",
                          os.path.normpath(os.path.join(here, "..", "vendor", "localdive", "src")))
