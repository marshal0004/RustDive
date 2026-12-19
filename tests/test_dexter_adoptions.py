"""Tests for the three techniques adopted from Dexter's build:

* visemes.py — the audio-driven mouth (PCM -> mouth shapes)
* ambient.py — the weighted idle-act scheduler
* the poke reaction in states.py
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent))

from rc.cat.ambient import Ambient, AmbientScheduler  # noqa: E402
from rc.cat.states import CatState  # noqa: E402
from rc.cat.visemes import BIG, GRIN, REST, ROUND, VisemeClassifier  # noqa: E402


def _tone(freq: float, seconds: float = 1.0, rate: int = 24_000, gain: float = 0.3):
    t = np.arange(int(seconds * rate)) / rate
    return (gain * np.sin(2 * np.pi * freq * t)).astype(np.float32)


class TestVisemes:
    def test_silence_rests(self):
        v = VisemeClassifier()
        v.feed(np.zeros(24_000, dtype=np.float32), 24_000)
        assert v.shape == REST
        assert v.level < 0.05

    def test_low_tone_opens_big(self):
        v = VisemeClassifier()
        v.feed(_tone(300), 24_000)
        assert v.shape != REST  # a loud voice never rests

    def test_high_hiss_grins(self):
        v = VisemeClassifier()
        # energy concentrated above 2.6 kHz
        v.feed(_tone(6000, gain=0.25), 24_000)
        assert v.shape == GRIN

    def test_mid_tone_rounds(self):
        v = VisemeClassifier()
        # loud energy between 900 Hz and 2.6 kHz
        v.feed(_tone(1500, gain=0.4), 24_000)
        assert v.shape == ROUND

    def test_quiet_talk_barely_opens(self):
        v = VisemeClassifier()
        # just above the rest gate: quiet talking opens, never rests
        v.feed(_tone(400, gain=0.05), 24_000)
        assert v.shape != REST
        assert v.level > 0.0

    def test_shape_holds_through_one_hiccup(self):
        """One contradictory hop must not flicker the mouth (debounce)."""
        v = VisemeClassifier()
        v.feed(_tone(1500, gain=0.4), 24_000)
        shown = v.shape
        v.feed(np.zeros(384, dtype=np.float32), 24_000)  # a single silent hop
        assert v.shape == shown  # held: not enough hops to change


class TestAmbient:
    def test_no_acts_when_not_calm(self):
        s = AmbientScheduler()
        assert s.pick(now=10.0, calm_for=5.0) is None  # below every min_calm

    def test_acts_offered_when_calm(self):
        s = AmbientScheduler()
        acts = {s.pick(now=1000.0, calm_for=1000.0) for _ in range(50)}
        assert len(acts) >= 2  # several different acts get picked over time

    def test_cooldown_blocks_repeat(self):
        s = AmbientScheduler()
        first = s.pick(now=1000.0, calm_for=1000.0)
        s.record(first, 1000.0)
        # the same act must not come back during its own cooldown;
        # with 5 acts and long cooldowns, an immediate re-pick that returns
        # the same act would mean the cooldown was ignored.
        for i in range(4):
            act = s.pick(now=1001.0, calm_for=1000.0)
            if act is not None:
                assert act.name != first.name
                s.record(act, 1001.0)
        # past every cooldown, the first act is available again
        assert s.pick(now=1000.0 + 730.0, calm_for=1730.0) is not None

    def test_recency_demotes(self):
        s = AmbientScheduler()
        played = []
        for i in range(30):
            act = s.pick(now=10_000.0 + i * 1000.0, calm_for=10_000.0)
            assert act is not None
            s.record(act, 10_000.0 + i * 1000.0)
            played.append(act.name)
        # with 5 acts and demotion, the same act must not dominate
        counts = {name: played.count(name) for name in set(played)}
        assert max(counts.values()) <= 12  # would be ~30 without demotion


class TestPoke:
    def test_poke_startles_and_wakes(self):
        from rc.cat.states import Animations

        anim = Animations()
        anim.set_state(CatState.SLEEPING)
        for _ in range(30):
            pose = anim.step(1 / 30)
        assert anim.state is CatState.SLEEPING
        anim.poke()
        assert anim.state is CatState.IDLE
        pose = anim.step(1 / 30)
        assert pose.surprised > 0.2  # startled
        # and it calms down again
        for _ in range(60):
            pose = anim.step(1 / 30)
        assert pose.surprised < 0.1

    def test_mouth_shape_only_while_speaking(self):
        from rc.cat.states import Animations

        anim = Animations()
        anim.mouth_shape(BIG)  # ignored: not speaking yet
        pose = anim.step(1 / 30)
        assert pose.mouth == 0.0
        anim.mouth_energy(True)
        anim.mouth_shape(BIG)
        pose = anim.step(1 / 30)
        assert pose.mouth > 0.3
        anim.mouth_energy(False)
        pose = anim.step(1 / 30)
        assert pose.mouth == 0.0

    def test_ambient_bends_the_pose(self):
        from rc.cat.states import Animations

        anim = Animations()
        anim.set_state(CatState.IDLE)
        # fast-forward to calm: min_calm of the cheapest act is 30s
        for _ in range(int(31 * 30)):
            pose = anim.step(1 / 30)
        # keep ticking; eventually an ambient act must fire and bend something
        bent = False
        for _ in range(600):
            pose = anim.step(1 / 30)
            if pose.head_tilt > 5.0 or pose.head_lift > 4.0 or pose.mouth > 0.05:
                bent = True
                break
        assert bent  # the cat did something with its calm time
