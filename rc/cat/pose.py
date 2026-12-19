"""The Pose dataclass: every knob of the cat's character per frame.

Lives in its own Qt-free module so the state machine (and its tests) run
wherever Python runs, while the art that paints a Pose needs PySide6.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class Pose:
    """Every knob of the character, changed a little per frame."""

    breath: float = 0.0
    """0..1, how deep the breathing swell is right now."""
    ear_l: float = 0.0
    ear_r: float = 0.0
    """Ear rotations, -1 laid back .. 1 perked."""
    blink: float = 0.0
    """0 eyes open .. 1 closed (visible whenever the glasses are tipped)."""
    glasses: float = 0.0
    """0 worn .. 1 tipped down to look at the user."""
    look: tuple[float, float] = field(default_factory=lambda: (0.0, 0.0))
    """Pupil offset, -1..1 each axis."""
    head_tilt: float = 0.0
    """Degrees, + tilts right."""
    head_lift: float = 0.0
    """Pixels the head sits higher (attention)."""
    mouth: float = 0.0
    """0 closed .. 1 open."""
    mouth_wide: float = 0.0
    """0 oval .. 1 pulled wide: grins, as the viseme classifier picks them."""
    wave: float = 0.0
    """0 arm down .. 1 raised and waving."""
    tap: float = 0.0
    """Foot-tap phase, in turns; 0 = no tapping."""
    bounce: float = 0.0
    """0..1, one happy hop."""
    zzz: float = 0.0
    """0..1, how much of the Zzz floats above."""
    whisker: float = 0.0
    """0..1, a whisker flick; -1..1 rotation angle in degrees *2."""
    surprised: float = 0.0
    """0..1: ears up, mouth round (an error or a startle)."""
