"""RC's session loop: LocalDive's voice hands around Friday's brain.

One microphone, one speaker, one wake word. A finished sentence from
LocalDive's listener goes through the Rust wake gate (`rc.wake`); when it
addresses RC, the request runs through Friday's agent (persona, memory,
tools), and LocalDive's decide/act stack executes anything that touches the
screen. Friday speaks the answer; the echo filter keeps its own voice out of
the next sentence.
"""

from __future__ import annotations

from collections.abc import Callable

from rc import wake


class RCSession:
    """Wires the three parts together; the caller drives it per sentence."""

    def __init__(self, agent, *, on_say: Callable[[str], None]) -> None:
        self._agent = agent          # Friday's Agent (persona, memory, tools)
        self._on_say = on_say        # LocalDive's voice output (TTS)
        self._awake = False

    def hear(self, transcript: str) -> str | None:
        """One finished sentence from the microphone. Returns RC's reply."""
        state = wake.wake_word(transcript)
        if state == "asleep":
            return None
        wanted = wake.request(transcript)
        if wanted == "" or wanted is None:
            # "RC!" on its own: greet and stay awake for the next sentence.
            self._awake = True
            return "Yes?"
        self._awake = False
        return self._agent.run(wanted)

    def say(self, text: str) -> None:
        self._on_say(text)

    def hear_and_say(self, transcript: str) -> bool:
        """Convenience: hear, run, speak. Returns whether RC answered."""
        reply = self.hear(transcript)
        if reply is None:
            return False
        self.say(reply)
        return True
