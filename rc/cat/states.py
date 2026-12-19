"""The cat's states and its small animations.

One CatState names what the cat is doing; one Animations object turns
"what the cat is doing" into Pose numbers over time. The window ticks at
~30 fps and repaints; nothing here touches audio or the agent.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum

from rc.cat.pose import Pose


class CatState(Enum):
    SLEEPING = "sleeping"      # idle a long time: eyes closed, z's float
    IDLE = "idle"              # awake, breathing, blinks, tail sways
    LISTENING = "listening"    # sound is coming in: ears toward it, pupils live
    ADDRESSED = "addressed"    # heard its name: glasses tip down, head lifts
    THINKING = "thinking"      # the agent runs: looks up, taps a foot
    ACTING = "acting"          # clicking/typing: leans in, quick glances
    SPEAKING = "speaking"      # TTS plays: mouth moves, paw waves on greeting
    SURPRISED = "surprised"    # an error/startle: ears back, mouth round


IDLE_SECONDS_TO_SLEEP = 120.0
"""Without sound this long, the cat dozes off."""


@dataclass
class _Signal:
    """A number that springs toward a target with a bit of overshoot."""

    value: float = 0.0
    target: float = 0.0
    speed: float = 6.0

    def step(self, dt: float) -> None:
        self.value += (self.target - self.value) * min(1.0, self.speed * dt)


@dataclass
class Animations:
    """Ticks once per frame and writes a Pose for the painter."""

    state: CatState = CatState.IDLE
    _t: float = 0.0
    _quiet_for: float = 0.0
    _blink_timer: float = 2.0
    _blink: float = 0.0
    _ear_twitch: float = -1.0
    _whisker_flick: float = -1.0
    _addressed_flash: float = 0.0
    _mouth_level: float = 0.0
    _look: tuple[float, float] = field(default_factory=lambda: (0.0, 0.0))
    _look_target: tuple[float, float] = field(default_factory=lambda: (0.0, 0.0))
    _glasses: _Signal = field(default_factory=lambda: _Signal(speed=10.0))
    _wave: _Signal = field(default_factory=lambda: _Signal())
    _head_lift: _Signal = field(default_factory=lambda: _Signal())
    _surprise: _Signal = field(default_factory=lambda: _Signal(speed=9.0))
    _perk_l: _Signal = field(default_factory=lambda: _Signal(speed=12.0))
    _perk_r: _Signal = field(default_factory=lambda: _Signal(speed=12.0))

    # ---- the state machine ----

    def set_state(self, state: CatState) -> None:
        if state is self.state:
            return
        self.state = state
        targets = {
            CatState.SLEEPING: dict(glasses=0.0, wave=0.0, head_lift=-4.0),
            CatState.IDLE: dict(glasses=0.0, wave=0.0, head_lift=0.0),
            CatState.LISTENING: dict(glasses=0.0, wave=0.0, head_lift=2.0),
            CatState.ADDRESSED: dict(glasses=1.0, wave=0.0, head_lift=6.0),
            CatState.THINKING: dict(glasses=1.0, wave=0.0, head_lift=3.0),
            CatState.ACTING: dict(glasses=1.0, wave=0.0, head_lift=4.0),
            CatState.SPEAKING: dict(glasses=1.0, wave=0.4, head_lift=5.0),
            CatState.SURPRISED: dict(glasses=0.4, wave=0.0, head_lift=8.0),
        }[state]
        self._glasses.target = targets["glasses"]
        self._wave.target = targets["wave"]
        self._head_lift.target = targets["head_lift"]
        if state is CatState.SURPRISED:
            self._surprise.value = 1.0
        self._surprise.target = 1.0 if state is CatState.SURPRISED else 0.0
        if state is CatState.ADDRESSED:
            self._addressed_flash = 1.0

    def sound(self, level: float) -> None:
        """A loudness block arrived (0..1). Wakes the cat, keeps it awake."""
        self._quiet_for = 0.0
        if self.state is CatState.SLEEPING:
            self.set_state(CatState.IDLE)
        if self.state in (CatState.IDLE, CatState.LISTENING):
            if level > 0.25:
                self.set_state(CatState.LISTENING)

    def mouth_energy(self, speaking: bool) -> None:
        self._mouth_level = 1.0 if speaking else 0.0

    # ---- per-frame ----

    def step(self, dt: float) -> Pose:
        """Advance every animation by `dt` seconds; the caller repaints."""
        self._t += dt
        self._quiet_for += dt
        if (
            self.state in (CatState.IDLE, CatState.LISTENING)
            and self._quiet_for > IDLE_SECONDS_TO_SLEEP
        ):
            self.set_state(CatState.SLEEPING)

        for sig in (self._glasses, self._wave, self._head_lift, self._surprise, self._perk_l, self._perk_r):
            sig.step(dt)

        # Blinking: not while deeply asleep (then the eyes stay shut anyway).
        self._blink_timer -= dt
        if self._blink_timer <= 0.0:
            self._blink_timer = 2.2 + 2.5 * _pseudo_random(self._t)
            self._blink = 0.14
        self._blink = max(0.0, self._blink - dt)

        # Idle ear twitches and whisker flicks now and then.
        if self._ear_twitch < 0.0 and _pseudo_random(self._t + 7.3) > 0.995:
            self._ear_twitch = 0.0
        if self._ear_twitch >= 0.0:
            self._ear_twitch += dt / 0.35
            if self._ear_twitch > 1.0:
                self._ear_twitch = -1.0
        if self._whisker_flick < 0.0 and _pseudo_random(self._t + 13.7) > 0.99:
            self._whisker_flick = 0.0
        if self._whisker_flick >= 0.0:
            self._whisker_flick += dt / 0.5
            if self._whisker_flick > 1.0:
                self._whisker_flick = -1.0

        # Pupils drift toward the look target.
        self._look = tuple(
            a + (b - a) * min(1.0, 5.0 * dt) for a, b in zip(self._look, self._look_target)
        )
        if self.state is CatState.LISTENING:
            self._look_target = (
                math.sin(self._t * 0.7) * 0.4,
                0.25 + 0.1 * math.sin(self._t * 1.1),
            )
        elif self.state is CatState.THINKING:
            self._look_target = (0.3 * math.sin(self._t * 0.9), -0.5)
        elif self.state is CatState.SLEEPING:
            self._look_target = (0.0, 0.0)

        self._addressed_flash = max(0.0, self._addressed_flash - dt * 1.5)
        return self._pose()

    def _pose(self) -> Pose:
        t = self._t
        asleep = self.state is CatState.SLEEPING
        breath = 0.5 + 0.5 * math.sin(t * (0.9 if asleep else 1.7))
        if asleep:
            breath *= 1.6

        ear_base = -0.55 if asleep else 0.1
        listening_boost = 0.5 if self.state is CatState.LISTENING else 0.0
        twitch = 0.0
        if self._ear_twitch >= 0.0:
            twitch = math.sin(self._ear_twitch * math.pi) * 0.5

        ear_l = ear_base + listening_boost + twitch
        ear_r = ear_base + listening_boost - twitch * 0.6
        if self._surprise.value > 0.05:
            ear_l = max(ear_l, self._surprise.value * 0.9)
            ear_r = max(ear_r, self._surprise.value * 0.9)

        whisker = 0.0
        if self._whisker_flick >= 0.0:
            whisker = math.sin(self._whisker_flick * math.pi)

        tap = 0.0
        if self.state is CatState.THINKING:
            tap = math.sin(t * 6.0) * 0.5 + 0.5

        bounce = 0.0
        if self.state is CatState.SPEAKING and self._addressed_flash > 0.0:
            bounce = abs(math.sin(t * 5.0)) * 0.4
        if self._surprise.value > 0.4:
            bounce = (self._surprise.value - 0.4) * 1.5

        mouth = self._mouth_level * (0.35 + 0.65 * abs(math.sin(t * 13.0)))

        wave = self._wave.value
        if wave > 0.05:
            wave = 0.5 + 0.5 * math.sin(t * 7.0)

        blink = 1.0 if asleep else max(self._blink > 0.0 and 0.9 or 0.0, 0.0)
        if asleep:
            blink = 1.0
        elif self._blink > 0.0:
            blink = math.sin(min(1.0, self._blink / 0.14) * math.pi)

        return Pose(
            breath=breath,
            ear_l=ear_l,
            ear_r=ear_r,
            blink=blink,
            glasses=self._glasses.value,
            look=self._look,
            head_tilt=2.0 * math.sin(t * 0.4) if not asleep else 4.0,
            head_lift=self._head_lift.value,
            mouth=mouth if self._mouth_level > 0.0 else 0.0,
            wave=wave,
            tap=tap,
            bounce=bounce,
            zzz=(t % 3.0) / 3.0 if asleep else 0.0,
            whisker=whisker,
            surprised=self._surprise.value,
        )


def _pseudo_random(x: float) -> float:
    """A smooth, deterministic noise in 0..1 (no RNG state to keep)."""
    return abs(math.sin(x * 12.9898) * 43758.5453 % 1.0)
