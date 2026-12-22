"""RC's entry point: run the merged assistant.

Two modes:
  rc voice   — LocalDive's microphone loop; every finished sentence goes
               through the Rust wake gate, and waking requests run through
               Friday's agent. Say "rc <request>" or just "rc" to wake it.
  rc text    — the same loop on stdin, for machines without a microphone.

Both parts stay importable and testable without audio hardware: the voice
loop is only entered when the voice stack imports cleanly (LocalDive's
optional extras) and a microphone is present.

`rc voice --debug` (or RC_DEBUG=1) prints every sentence the recognizer
hears and the wake decision, so a wake word that does not wake RC shows
what it was misspelled as instead of failing silently.
"""

from __future__ import annotations

import os
import sys
import threading
import time
import traceback

from rc import hearing
from rc.session import RCSession


def make_agent(language: str = "english"):
    """Friday's brain, imported lazily: it pulls its whole plugin tree."""
    sys.path.insert(0, _friday_path())
    from agent.core import Agent
    from core.registry import discover_plugins

    discover_plugins()  # Friday's main.py does this before building an agent;
    return Agent(language=language)  # without it the agent would have no tools.


_RECOGNIZED = {"english": "en", "hinglish": "hi"}
"""The recognition language of the listener for each agent language."""


def _listen_language(config: dict, language: str) -> str:
    """Point the recognizer at the agent's language; returns the language code.

    Whisper auto-detects the language of every sentence, and a voice
    assistant's sentences are short: on half a second of an Indian accent the
    detection regularly picks Hindi, so "hey jarvis" comes back in
    Devanagari ("ये जर्विस") and the wake gate never sees a Latin spelling.
    A code like "en" skips the detection — and makes the first word arrive
    sooner. A language the user pinned in localdive's config keeps priority;
    only "auto" is replaced.
    """
    listen = config.setdefault("listen", {})
    if str(listen.get("language") or "auto") == "auto":
        listen["language"] = _RECOGNIZED.get(language, "en")
    return str(listen["language"])


def _listen_task(config: dict, language: str) -> str:
    """The whisper task for the agent's language: Hindi-in, English-out.

    A hinglish user speaks Hindi and the agent runs in English; the bridge
    is whisper's translate task, which writes English whatever was spoken —
    one decode, no second pass. The critical lesson of the first attempt:
    the plumbing alone is not enough, because the config default is
    "transcribe" and nobody edits a config file mid-conversation — a real
    run stayed in Devanagari and nothing visibly changed. The "hinglish"
    flag must switch the task itself, exactly as it sets the language. A
    task the user pinned in localdive's config keeps priority; the default
    is replaced only for the language that needs it. Only "transcribe" —
    the do-nothing default — is replaced; a deliberate pin (either task)
    is a user choice and stands.
    """
    listen = config.setdefault("listen", {})
    pinned = str(listen.get("task") or "transcribe")
    if language != "hinglish" or pinned != "transcribe":
        return pinned
    listen["task"] = "translate"
    return str(listen["task"])


def _friday_path() -> str:
    import os

    return os.environ.get("RC_FRIDAY_PATH", _default_friday())


def _default_friday() -> str:
    import os

    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.normpath(os.path.join(here, "..", "vendor", "friday"))


def _warm_up_brain(agent) -> None:
    """Load the model and prefill RC's prompts, reporting progress.

    Without this the first wake pays the model load plus a several-
    thousand-token prefill — tens of seconds of silence that read exactly
    like a dead wake word. Errors print here, at startup, with the fix;
    they are never raised.
    """
    started = time.monotonic()
    ok, error = agent.warm_up()
    if ok:
        print(f"[rc] brain warm: the model is ready ({time.monotonic() - started:.0f}s).", flush=True)
    else:
        print(f"[rc] brain problem: {error}", flush=True)
        print("[rc] RC is listening anyway; it will say the fix out loud when asked.", flush=True)


def run_text(language: str = "english") -> None:
    """The REPL: every line is one sentence through the session."""
    agent = make_agent(language)
    session = RCSession(agent, on_say=print,
                        on_think=lambda: print("[rc] thinking…", flush=True))
    print("RC is listening (text mode). Say 'rc <request>'; empty line quits.")
    print("[rc] warming the brain…", flush=True)
    _warm_up_brain(agent)  # synchronous: the REPL can afford the start-up wait
    for line in sys.stdin:
        line = line.strip()
        if not line:
            break
        try:
            if not session.hear_and_say(line):
                print("(RC stays asleep: the sentence did not address it.)")
        except Exception:
            # The session already guards the agent call; this guards the
            # rest of the plumbing so the REPL never dies mid-conversation.
            traceback.print_exc()
            print("(RC hit an error; keep typing.)")


def run_voice(language: str = "english") -> None:
    """The microphone loop: LocalDive's listener feeds the session."""
    sys.path.insert(0, _localdive_path())
    try:
        from localdive.config import load_config
        from localdive.voice.setup import VoiceSetup
    except ImportError as exc:  # the voice extras are not installed
        raise SystemExit(
            "The voice stack is not installed. Run `pip install -e '.[voice]'` "
            "in the localdive checkout, or use `rc text`."
        ) from exc

    agent = make_agent(language)
    config = load_config()
    recognition = _listen_language(config, language)
    task = _listen_task(config, language)
    voice = VoiceSetup(config)
    heard: list[str] = []
    live = _LiveLine()  # the partial transcript while it is still spoken
    listener = voice.listener(
        lambda kind, value: (
            heard.append(str(value)) if kind == "final" and value
            else live.update(str(value)) if kind == "partial" else None
        )
    )
    speaker = voice.speaker()
    session = RCSession(agent, on_say=speaker.speak,
                        on_think=lambda: print("[rc] thinking…", flush=True),
                        on_awake=lambda request: print(
                            f"[rc] awake: {request or 'yes?'}", flush=True))

    # The audio wake word taps the microphone blocks, like the cat does.
    from rc.wakeword import Spotter

    spotter = Spotter()
    microphone = getattr(listener, "_microphone", None)
    if microphone is not None and spotter.ready:
        inner_block = microphone.on_block

        def on_block(block, inner=inner_block):
            spotter.feed(block)
            inner(block)

        microphone.on_block = on_block

    debug = "--debug" in sys.argv[1:] or bool(os.environ.get("RC_DEBUG"))
    print("RC is listening. Say 'hey jarvis', 'hey friday' or 'rc' to wake it.")
    if debug:
        spot = "on" if spotter.ready else "off (no KWS models or sherpa-onnx)"
        print(f"[rc] recognizer language: {recognition}; task: {task}; audio spotter: {spot}")
    else:
        print("Every sentence is logged; --debug also shows why it stays asleep.")
    # Warm the model in the background: the microphone must start
    # listening immediately, and the first wake must not pay the load.
    print("[rc] warming the brain…", flush=True)
    threading.Thread(target=_warm_up_brain, args=(agent,), daemon=True).start()
    try:
        while True:
            while heard:
                text = heard.pop(0)
                # A bug anywhere in this block must not end the session:
                # print the traceback and keep the microphone alive.
                try:
                    _answer(session, text, spotter, debug, live)
                except Exception:
                    traceback.print_exc()
            time.sleep(0.05)
    finally:
        listener.close()


def _answer(session: RCSession, text: str, spotter, debug: bool, live: _LiveLine) -> None:
    """One finished sentence through the session, with the always-on stages.

    Every sentence is logged, not only with --debug: in a voice loop, silence
    after a wake reads exactly like a dead wake word. The stages the user can
    see are the live partials (printed as they arrive), the finished sentence,
    and — through the session — "thinking" the moment the brain starts.
    """
    live.done()
    # A name the spotter heard on raw audio wakes RC even when
    # the recognizer misspelled it in the transcript.
    heard_name = spotter.take()
    print(f"[rc] heard: {text!r}", flush=True)
    if not session.hear_and_say(text, heard_name=heard_name):
        if debug:
            if heard_name is None and hearing.is_junk(text):
                print(f"[rc] stays asleep: recognizer junk ({text!r}).", flush=True)
            else:
                print("[rc] stays asleep: no wake word in that sentence.", flush=True)


class _LiveLine:
    """The live transcript, one line that rewrites itself in place.

    The listener emits a partial every few hundred milliseconds while the
    user is still speaking; printing each on its own line buries the answer
    under screens of repeats. One carriage-returned line shows exactly what
    the recognizer has so far — the jiwa island's live text, in a terminal.
    """

    def __init__(self) -> None:
        self._last = ""

    def update(self, text: str) -> None:
        if not text or text == self._last:
            return
        self._last = text
        print(f"\r[rc] live: {text[:78]}", end="", flush=True)

    def done(self) -> None:
        """Finish the line, so the next print starts on a fresh one."""
        if self._last:
            print()
            self._last = ""


def run_cat(language: str = "english") -> None:
    """The on-screen cat: the whole assistant, no terminal needed."""
    sys.path.insert(0, _localdive_path())
    try:
        from rc.cat.app import run_cat as _run
    except ImportError as exc:
        raise SystemExit(
            "The cat needs PySide6: pip install PySide6 (or `pip install -e '.[ui]'`)"
        ) from exc
    _run(language)


def _localdive_path() -> str:
    import os

    return os.environ.get("RC_LOCALDIVE_PATH", _default_localdive())


def _default_localdive() -> str:
    import os

    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.normpath(os.path.join(here, "..", "vendor", "localdive", "src"))


def main() -> None:
    mode = sys.argv[1] if len(sys.argv) > 1 else "cat"
    language = "english"
    if "--hinglish" in sys.argv:
        language = "hinglish"
    if mode == "voice":
        run_voice(language)
    elif mode == "cat":
        run_cat(language)
    else:
        run_text(language)


if __name__ == "__main__":
    main()
