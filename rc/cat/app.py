"""The cat app: the on-screen cat wired to RC's voice loop.

Threading, because every piece blocks somewhere:
  * Qt's main thread: paints the cat at ~30 fps, never blocks.
  * The listener thread (localdive's own): emits level/partial/final events.
  * One worker thread: runs the agent and the TTS, so neither freezes the cat.

Events flow into the Qt thread via QueuedConnections on the window itself,
so paintEvent and the voice loop never touch the same data at once.
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path

from PySide6.QtCore import QObject, Qt, Signal
from PySide6.QtGui import QImage, QMouseEvent, QPixmap
from PySide6.QtWidgets import QApplication

from rc.cat.states import CatState
from rc.cat.visemes import VisemeClassifier
from rc.cat.window import CatWindow
from rc.session import RCSession
from rc.wakeword import Spotter


class VoiceBridge(QObject):
    """Carries events from the listener thread into Qt's thread."""

    level = Signal(float)
    partial = Signal(str)
    final = Signal(str)
    microphone = Signal(str)

    def __init__(self) -> None:
        super().__init__()
        self.moveToThread(QApplication.instance().thread())


class CatApp:
    """Wires voice, brain and cat together and runs the Qt loop."""

    def __init__(
        self,
        session: RCSession,
        listener,             # localdive Listener; events arrive on its thread
        speaker,              # speak(text) blocks until played; stop() kills it
        language: str = "english",
    ) -> None:
        self._session = session
        self._listener = listener
        self._speaker = speaker
        self._app = QApplication.instance() or QApplication(sys.argv[:1])
        self._window = CatWindow()
        self._bridge = VoiceBridge()
        self._visemes = VisemeClassifier()

        # The mouth follows the audio that actually plays: tap the player's
        # block callback (Dexter drives its mouth from the PCM it plays).
        player = getattr(speaker, "_player", None)
        if player is not None:
            inner = getattr(player, "_on_play", None)

            def on_play(block, rate, inner=inner):
                try:
                    self._visemes.feed(block, rate)
                    self._window._anim.mouth_shape(self._visemes.shape)
                except Exception:
                    pass  # the mouth is cosmetic; never break playback
                if callable(inner):
                    inner(block, rate)

            player._on_play = on_play

        self._bridge.level.connect(self._window.show_level)
        self._bridge.partial.connect(self._on_partial)
        self._bridge.final.connect(self._on_final)
        self._window.wants_mute.connect(self._set_mute)

        # The audio wake word ("hey jarvis" / "hey friday" / "hey rc") runs
        # on the microphone blocks themselves, so it works while the agent
        # thinks and even while the cat speaks. Tap the mic like the player
        # is tapped for visemes: LocalDive's Microphone keeps on_block as a
        # plain attribute.
        self._spotter = Spotter()
        microphone = getattr(self._listener, "_microphone", None)
        if microphone is not None and self._spotter.ready:
            inner_block = microphone.on_block

            def on_block(block, inner=inner_block):
                self._spotter.feed(block)
                inner(block)

            microphone.on_block = on_block

        self._busy = threading.Lock()
        self._muted = False
        self._stop_agent = threading.Event()  # barge-in: set while the agent runs

        self._make_tray_icon()
        self._window.show_state(CatState.IDLE)
        self._window.show()

    # ---- the voice events (all on Qt's thread via the bridge) ----

    def _on_partial(self, text: str) -> None:
        if self._busy.locked():
            return
        if text:
            # The bubble shows what the recognizer has so far, the way jiwa's
            # island does: the user sees their words appear as they speak.
            self._window.show_heard(text, live=True)
            self._window.show_state(CatState.LISTENING)

    def _on_final(self, text: str) -> None:
        if self._busy.locked():
            # Barge-in: a wake word or "stop" interrupts what RC is doing.
            self._barge_in(text)
            return
        if not text:
            self._window.clear_bubble()  # the live partial ends here, not later
            if not self._muted:
                self._window.show_state(CatState.IDLE)
            return
        from rc import wake

        heard_name = self._spotter.take()
        if wake.wake_word(text) == "asleep" and heard_name is None:
            self._window.clear_bubble()  # unrelated speech: the partial is over
            return  # neither the transcript nor the audio heard a name
        self._window.show_heard(text)
        # The session re-runs the wake gate; hand it the whole transcript.
        threading.Thread(target=self._run_request, args=(text, heard_name), daemon=True).start()

    def _barge_in(self, text: str) -> None:
        """While RC is thinking or speaking, a wake word stops it."""
        heard_name = self._spotter.take()
        if heard_name is None:
            return  # ordinary speech while busy is ignored, as before
        try:
            self._speaker.stop()  # silence the voice mid-sentence
        except Exception:
            pass
        self._stop_agent.set()   # and the agent's reply is dropped

    # ---- the request, off the Qt thread ----

    def _run_request(self, transcript: str, heard_name: str | None = None) -> None:
        with self._busy:
            self._stop_agent.clear()
            self._window.show_state(CatState.THINKING)
            reply = self._session.hear(transcript, heard_name=heard_name)
            if self._stop_agent.is_set():
                self._window.show_state(CatState.IDLE)
                return  # barged in: the user spoke again, drop this reply
            if reply is None:  # the second check disagreed; back to idle
                self._window.show_state(CatState.IDLE)
                return
            self._window.show_reply(reply)
            self._window.show_state(CatState.SPEAKING)
            self._say(reply)
            self._window.show_state(CatState.IDLE)

    def _say(self, text: str) -> None:
        """Speak on this (worker) thread: speak() blocks until it has played."""
        self._window.set_speaking(True)
        try:
            self._speaker.speak(text)
        except Exception:
            pass  # the cat stays alive even if the voice breaks
        finally:
            self._window.set_speaking(False)

    # ---- controls ----

    def _set_mute(self, muted: bool) -> None:
        self._muted = muted
        try:
            self._listener.mute(muted)
        except Exception:
            pass
        self._window.show_state(CatState.SLEEPING if muted else CatState.IDLE)

    def _make_tray_icon(self) -> None:
        """A little static head as the tray icon, rendered from the art."""
        from PySide6.QtGui import QImage, QPainter

        from rc.cat.art import draw_cat
        from rc.cat.states import Animations

        anim = Animations()
        anim.set_state(CatState.IDLE)
        pose = anim.step(1 / 30)
        img = QImage(64, 64, QImage.Format.Format_ARGB32)
        img.fill(0)
        p = QPainter(img)
        p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        p.scale(0.32, 0.32)
        p.translate(-6.0, -6.0)
        draw_cat(p, pose, 220.0)
        p.end()
        self._window.attach_tray(QPixmap.fromImage(img))

    # ---- running ----

    def run(self) -> None:
        self._app.aboutToQuit.connect(self._shutdown)
        self._app.exec()

    def on_event(self, kind: str, value) -> None:
        """Called from the listener's thread for every voice event."""
        if kind == "level":
            self._bridge.level.emit(float(value))
        elif kind == "partial":
            self._bridge.partial.emit(str(value))
        elif kind == "final":
            self._bridge.final.emit(str(value))
        elif kind == "microphone":
            if value:  # a reason: the mic went away
                self._window.show_state(CatState.SURPRISED)

    def _shutdown(self) -> None:
        try:
            self._listener.close()
        except Exception:
            pass


def run_cat(language: str = "english") -> None:
    """`rc cat`: the whole JARVIS in one call. Raises SystemExit with a fix
    message when a voice part is missing, instead of a stack trace."""
    from PySide6.QtWidgets import QApplication

    from localdive.config import load_config
    from localdive.voice.setup import VoiceSetup

    from rc.__main__ import _listen_language, make_agent

    # Qt first: the bridge and window need a QApplication to exist.
    app = QApplication.instance() or QApplication(sys.argv[:1])

    config = load_config()
    # The cat speaks the agent's language; the listener must decode it, or
    # Whisper's per-sentence detection writes an accent in the wrong script.
    _listen_language(config, language)
    voice = VoiceSetup(config)
    try:
        speaker = voice.speaker()
    except Exception as error:
        raise SystemExit(f"The voice is not ready: {error}\nRun: localdive models pull voice")

    cat: CatApp | None = None
    early_events: list[tuple[str, object]] = []

    def on_event(kind: str, value) -> None:
        # The agent loads for seconds; hold what the mic heard until the cat is up.
        if cat is None:
            early_events.append((kind, value))
            return
        cat.on_event(kind, value)

    try:
        listener = voice.listener(on_event)
    except Exception as error:
        raise SystemExit(f"No microphone: {error}")

    agent = make_agent(language)
    session = RCSession(agent, on_say=lambda text: None)  # the cat speaks, not the session
    cat = CatApp(session, listener, speaker, language)
    for kind, value in early_events:  # replay: nothing said during startup is lost
        cat.on_event(kind, value)
    cat.run()
