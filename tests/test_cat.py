"""Cat tests: the state machine, the art, and the app wiring.

None of these open a microphone or Qt's event loop: the window is exercised
offscreen, the app with fakes for listener/speaker/agent.
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

from rc.cat.states import IDLE_SECONDS_TO_SLEEP, Animations, CatState  # noqa: E402


def _qt_available() -> bool:
    try:
        import PySide6.QtWidgets  # noqa: F401

        return True
    except Exception:  # missing wheel or missing system GL libraries
        return False


qt = pytest.mark.skipif(not _qt_available(), reason="PySide6 or its system GL libraries are missing")


def test_states_move_and_settle():
    anim = Animations()
    anim.set_state(CatState.ADDRESSED)
    for _ in range(60):
        pose = anim.step(1 / 30)
    assert pose.glasses > 0.9      # the glasses tipped down
    assert pose.head_lift > 3.0    # the head lifted
    assert pose.surprised < 0.1    # calm: no leftover startle


def test_sleeping_after_long_idle():
    anim = Animations()
    anim.set_state(CatState.IDLE)
    slept = False
    for _ in range(int(IDLE_SECONDS_TO_SLEEP * 30) + 30):
        pose = anim.step(1 / 30)
        if anim.state is CatState.SLEEPING:
            slept = True
    assert slept
    assert pose.zzz >= 0.0
    assert pose.blink >= 0.99  # eyes shut
    anim.sound(0.6)  # a noise wakes it and holds its attention
    assert anim.state is CatState.LISTENING


def test_sound_keeps_it_awake_and_listening():
    anim = Animations()
    anim.set_state(CatState.IDLE)
    for _ in range(30):
        anim.step(1 / 30)
    anim.sound(0.6)
    assert anim.state is CatState.LISTENING


def test_mouth_moves_only_while_speaking():
    anim = Animations()
    anim.set_state(CatState.SPEAKING)
    anim.mouth_energy(True)
    open_mouth = anim.step(1 / 30).mouth
    anim.mouth_energy(False)
    closed_mouth = anim.step(1 / 30).mouth
    assert open_mouth > closed_mouth


def test_surprise_fades_back():
    anim = Animations()
    anim.set_state(CatState.SURPRISED)
    assert anim.step(1 / 30).surprised > 0.5
    anim.set_state(CatState.IDLE)
    for _ in range(60):
        pose = anim.step(1 / 30)
    assert pose.surprised < 0.1


def test_pose_stays_in_range():
    """No animation may push a Pose value out of its documented range."""
    import math

    anim = Animations()
    anim.set_state(CatState.SPEAKING)
    anim.mouth_energy(True)
    for state in CatState:
        anim.set_state(state)
        for i in range(120):
            pose = anim.step(1 / 30)
            assert -1.0 <= pose.ear_l <= 1.0 + 1e-6, (state, pose.ear_l)
            assert 0.0 <= pose.blink <= 1.0
            assert 0.0 <= pose.glasses <= 1.0
            assert 0.0 <= pose.mouth <= 1.0
            assert 0.0 <= pose.bounce <= 1.0
            assert 0.0 <= pose.zzz <= 1.0
            assert math.isfinite(pose.head_tilt)




@pytest.fixture()
def qapp():
    from PySide6.QtWidgets import QApplication

    app = QApplication.instance() or QApplication([])
    yield app


@qt
def test_window_paints_offscreen(qapp, tmp_path):
    from PySide6.QtGui import QImage, QPainter

    from rc.cat.art import H, W, draw_cat
    from rc.cat.states import Animations

    anim = Animations()
    anim.set_state(CatState.ADDRESSED)
    pose = anim.step(1 / 30)
    img = QImage(400, int(400 * H / W), QImage.Format.Format_ARGB32)
    img.fill(0)
    painter = QPainter(img)
    draw_cat(painter, pose, 400.0)
    painter.end()
    assert img.save(str(tmp_path / "cat.png"))
    try:
        from PIL import Image

        with Image.open(tmp_path / "cat.png") as opened:
            assert opened.size == (400, 440)
    except ImportError:  # Pillow is not part of the cat extra; Qt saved it
        assert (tmp_path / "cat.png").stat().st_size > 0


@qt
def test_app_wiring_with_fakes(qapp):
    """A full request: final event -> wake gate -> agent -> bubble + speak."""
    from rc.cat.app import CatApp
    from rc.session import RCSession

    class FakeListener:
        def __init__(self):
            self.muted = None

        def mute(self, muted):
            self.muted = muted

        def close(self):
            pass

    class FakeSpeaker:
        def __init__(self):
            self.said = []

        def speak(self, text):
            self.said.append(text)

    class FridayLikeAgent:
        def run(self, user_input):
            yield {"type": "done", "content": f"did: {user_input}", "final": True}

    listener, speaker = FakeListener(), FakeSpeaker()
    session = RCSession(FridayLikeAgent(), on_say=lambda t: None)
    app = CatApp(session, listener, speaker)
    app._window.show()

    app.on_event("final", "rc open the mail")
    # the request runs on a worker thread; wait for it
    import time

    deadline = time.monotonic() + 5.0
    while not speaker.said and time.monotonic() < deadline:
        qapp.processEvents()
        time.sleep(0.01)
    assert speaker.said == ["did: open the mail"]
    assert app._window._bubble is not None
    assert app._window._bubble[1] == "did: open the mail"


@qt
def test_app_ignores_unaddressed_and_greets_on_bare_name(qapp):
    from rc.cat.app import CatApp
    from rc.session import RCSession

    class FakeListener:
        def mute(self, muted): ...
        def close(self): ...

    class FakeSpeaker:
        def __init__(self):
            self.said = []

        def speak(self, text):
            self.said.append(text)

    class IdleAgent:
        def run(self, user_input):  # pragma: no cover - must not be called
            raise AssertionError("the agent must not run for unrelated speech")

    session = RCSession(IdleAgent(), on_say=lambda t: None)
    app = CatApp(session, FakeListener(), FakeSpeaker())
    app.on_event("final", "what time is it")
    assert app._window._bubble is None

    app.on_event("final", "hey rc")
    import time

    deadline = time.monotonic() + 5.0
    while not app._speaker.said and time.monotonic() < deadline:
        qapp.processEvents()
        time.sleep(0.01)
    assert app._speaker.said == ["Yes?"]


@qt
def test_app_shows_the_live_partial_then_the_final(qapp):
    """The jiwa lifecycle in the bubble: partials appear while speaking, the
    final replaces them, and unrelated speech clears what the partial held."""
    from rc.cat.app import CatApp
    from rc.session import RCSession

    class FakeListener:
        def mute(self, muted): ...

        def close(self): ...

    class FakeSpeaker:
        def __init__(self):
            self.said = []

        def speak(self, text):
            self.said.append(text)

    class FridayLikeAgent:
        def run(self, user_input):
            yield {"type": "done", "content": f"did: {user_input}", "final": True}

    session = RCSession(FridayLikeAgent(), on_say=lambda t: None)
    app = CatApp(session, FakeListener(), FakeSpeaker())
    app._window.show()

    # Partials grow: each replaces the last, all under the live title.
    app.on_event("partial", "open")
    assert app._window._bubble == ("hearing…", "open")
    app.on_event("partial", "open the browser")
    assert app._window._bubble == ("hearing…", "open the browser")
    # A live partial never times out on its own.
    assert app._window._bubble_until == float("inf")

    # The final replaces it under the finished title, and runs the request.
    app.on_event("final", "rc open the browser")
    assert app._window._bubble == ("you said", "rc open the browser")
    import time

    deadline = time.monotonic() + 5.0
    while not app._speaker.said and time.monotonic() < deadline:
        qapp.processEvents()
        time.sleep(0.01)
    assert app._speaker.said == ["did: open the browser"]

    # Unrelated speech after a live partial clears the bubble, not lingers it.
    app.on_event("partial", "some chatter")
    assert app._window._bubble == ("hearing…", "some chatter")
    app.on_event("final", "some chatter")  # asleep: no wake word
    assert app._window._bubble is None

    # Noise-only finals (the recognizer decided the sound was nothing) clear too.
    app.on_event("partial", "maybe noise")
    app.on_event("final", "")
    assert app._window._bubble is None
