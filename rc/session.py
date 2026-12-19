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
        reply = self._final_reply(self._agent.run(wanted))
        self._flush_memory()
        return reply

    def _flush_memory(self) -> None:
        """Friday's desktop server persists memory after each request; RC must
        too, or everything it remembered dies with the process."""
        try:
            sys_path = __import__("sys").path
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

    def hear_and_say(self, transcript: str) -> bool:
        """Convenience: hear, run, speak. Returns whether RC answered."""
        reply = self.hear(transcript)
        if reply is None:
            return False
        self.say(reply)
        return True
