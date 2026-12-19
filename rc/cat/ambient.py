"""Ambient idle behaviors: the cat fills calm time with small acts.

The technique is Dexter's: each ambient animation has a weight, a cooldown
and a minimum calm time; when the cat has been calm long enough, one is
picked at random, weighted, with recently played ones demoted so the cat
does not repeat itself. Pure Python, no Qt, so it tests anywhere.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Callable

from rc.cat.pose import Pose


@dataclass(frozen=True)
class Ambient:
    """One small idle act and when the cat may do it again."""

    name: str
    weight: float
    """Relative chance when picked."""
    cooldown: float
    """Seconds after playing before this act is offered again."""
    min_calm: float
    """The cat must have been calm this long first."""
    recency_rank: tuple[float, ...] = (0.6, 0.9, 1.0)
    """Demotion factors for the last, second-last, third-last played acts."""
    duration: float = 2.0
    """How long the act takes, in seconds."""


GROOM = Ambient("groom", weight=4.0, cooldown=240.0, min_calm=40.0, duration=2.5)
YAWN = Ambient("yawn", weight=3.0, cooldown=600.0, min_calm=120.0, duration=1.8)
LOOK_AROUND = Ambient("look-around", weight=3.0, cooldown=180.0, min_calm=30.0, duration=2.2)
SHAKE = Ambient("shake", weight=3.0, cooldown=540.0, min_calm=90.0, duration=1.2)
STRETCH = Ambient("stretch", weight=3.0, cooldown=720.0, min_calm=60.0, duration=2.8)

DEFAULT_AMBIENTS = (GROOM, YAWN, LOOK_AROUND, SHAKE, STRETCH)


@dataclass
class AmbientScheduler:
    """Picks the next idle act; the states module performs whatever it picks."""

    ambient: tuple[Ambient, ...] = DEFAULT_AMBIENTS
    _last_played: list[str] = field(default_factory=list)
    _last_at: dict[str, float] = field(default_factory=dict)

    def pick(self, now: float, calm_for: float) -> Ambient | None:
        """Return an act to play, or None when the cat is not calm enough.

        `now` is seconds; `calm_for` is how long the cat has been in a calm
        state (idle or listening but not addressed). Callers only offer the
        picker when they want a new act, not every frame.
        """
        offered: list[tuple[float, Ambient]] = []
        for act in self.ambient:
            if calm_for < act.min_calm:
                continue
            played = self._last_at.get(act.name)
            if played is not None and now - played < act.cooldown:
                continue
            demotion = 1.0
            if act.name in self._last_played:
                rank = self._last_played.index(act.name)
                if rank < len(act.recency_rank):
                    demotion = act.recency_rank[rank]
            weight = act.weight * demotion
            if weight > 0:
                offered.append((weight, act))
        if not offered:
            return None
        total = sum(weight for weight, _ in offered)
        choice = random.random() * total
        for weight, act in offered:
            choice -= weight
            if choice <= 0:
                return act
        return offered[-1][1]

    def record(self, act: Ambient, now: float) -> None:
        """Call when the act actually starts playing."""
        self._last_at[act.name] = now
        if act.name in self._last_played:
            self._last_played.remove(act.name)
        self._last_played.insert(0, act.name)
        if len(self._last_played) > 4:
            self._last_played.pop()


@dataclass
class AmbientPlayer:
    """Performs the picked act by bending a Pose over its duration."""

    scheduler: AmbientScheduler = field(default_factory=AmbientScheduler)
    _active: Ambient | None = None
    _started: float = 0.0
    _rng: random.Random = field(default_factory=random.Random)

    def offer(self, now: float, calm_for: float) -> bool:
        """Maybe start a new act. True when one started; the caller repaints."""
        if self._active is not None:
            return False
        act = self.scheduler.pick(now, calm_for)
        if act is None:
            return False
        self._active = act
        self._started = now
        self.scheduler.record(act, now)
        return True

    def apply(self, pose: Pose, now: float) -> None:
        """Bend `pose` while an act runs; clears the act when it ends."""
        act = self._active
        if act is None:
            return
        t = (now - self._started) / act.duration
        if t >= 1.0:
            self._active = None
            return
        phase = 0.5 - 0.5 * math.cos(2.0 * math.pi * t)
        if act.name == "groom":
            pose.head_tilt += 14.0 * phase
            pose.ear_l = min(1.0, pose.ear_l + 0.2)
            pose.whisker = phase
        elif act.name == "yawn":
            pose.mouth = max(pose.mouth, phase)
            pose.ear_l -= 0.5 * phase
            pose.ear_r -= 0.5 * phase
            pose.blink = max(pose.blink, phase * 0.4)
        elif act.name == "look-around":
            pose.look = (phase * 1.0 - 0.5, pose.look[1])
            pose.head_tilt += (phase - 0.5) * 8.0
        elif act.name == "shake":
            pose.head_tilt += (0.5 - phase) * 16.0 * math.sin(t * 40.0)
        elif act.name == "stretch":
            pose.head_lift += 6.0 * phase
            pose.ear_l = max(pose.ear_l, 0.5 * phase)
            pose.ear_r = max(pose.ear_r, 0.5 * phase)
