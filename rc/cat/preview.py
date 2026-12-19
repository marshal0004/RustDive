"""Render every cat state (and a few animation frames) to PNGs for review."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from PySide6.QtCore import QSize
from PySide6.QtGui import QImage, QPainter
from PySide6.QtWidgets import QApplication

from rc.cat.art import H, W, draw_cat
from rc.cat.states import Animations, CatState

OUT = Path("/tmp/cat_preview")
SIZE = 200.0


def render_pose(name: str, pose) -> None:
    app = QApplication.instance() or QApplication([])
    img = QImage(QSize(int(SIZE * 2), int(SIZE * 2 * H / W)), QImage.Format.Format_ARGB32)
    img.fill(0)  # transparent
    p = QPainter(img)
    p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    p.scale(2.0, 2.0)
    draw_cat(p, pose, SIZE)
    p.end()
    img.save(str(OUT / f"{name}.png"))
    print("wrote", name)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for state in CatState:
        anim = Animations()
        anim.set_state(state)
        # advance time so the springs settle into the state's look
        for _ in range(60):
            pose = anim.step(1 / 30)
        if state is CatState.SPEAKING:
            anim.mouth_energy(True)
            pose = anim.step(1 / 30)
        if state is CatState.LISTENING:
            anim.sound(0.5)
            pose = anim.step(1 / 30)
        render_pose(f"state_{state.value}", pose)

    # a strip of speaking frames, to check the mouth and wave
    anim = Animations()
    anim.set_state(CatState.SPEAKING)
    anim.mouth_energy(True)
    for i in range(4):
        for _ in range(5):
            pose = anim.step(1 / 30)
        render_pose(f"speak_{i}", pose)


if __name__ == "__main__":
    main()
