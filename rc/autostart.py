"""Install RC so the cat starts with your login — no terminal needed.

`rc-autostart install` writes ~/.config/autostart/rc-cat.desktop (XDG,
works on GNOME/KDE/hyprland and most Linux desktops) and offers a .desktop
launcher for the app menu. `rc-autostart remove` undoes it.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ENTRY = """\
[Desktop Entry]
Type=Application
Name=RC
Comment=The RC assistant: a cat that listens and does what you say
Exec={exec}
Icon={icon}
Terminal=false
Categories=Utility;
StartupWMClass=rc
X-GNOME-Autostart-enabled=true
"""


def _autostart_dir() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME")
    root = Path(base) if base else Path.home() / ".config"
    return root / "autostart"


def _rc_command() -> str:
    """How to start RC on this machine: the venv's `rc` console script."""
    exe = Path(sys.executable).with_name("rc")
    if exe.exists():
        return str(exe)
    return f"{sys.executable} -m rc cat"


def install(*, also_menu: bool = True) -> Path:
    target = _autostart_dir() / "rc-cat.desktop"
    target.parent.mkdir(parents=True, exist_ok=True)
    icon = _write_icon()
    target.write_text(ENTRY.format(exec=_rc_command(), icon=str(icon)))
    if also_menu:
        menu = (
            Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share"))
            / "applications"
            / "rc-cat.desktop"
        )
        menu.parent.mkdir(parents=True, exist_ok=True)
        menu.write_text(target.read_text())
        print(f"Menu launcher: {menu}")
    print(f"RC will start with your login: {target}")
    return target


def remove() -> None:
    for path in (_autostart_dir() / "rc-cat.desktop",):
        if path.exists():
            path.unlink()
            print(f"Removed {path}")
    menu = (
        Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share"))
        / "applications"
        / "rc-cat.desktop"
    )
    if menu.exists():
        menu.unlink()
        print(f"Removed {menu}")


def _write_icon() -> Path:
    """A small PNG of the cat's head for the launcher and tray."""
    try:
        from PySide6.QtCore import QSize
        from PySide6.QtGui import QImage, QPainter, QPixmap
        from PySide6.QtWidgets import QApplication

        from rc.cat.art import H, W, draw_cat
        from rc.cat.states import Animations, CatState

        app = QApplication.instance() or QApplication(sys.argv[:1])
        anim = Animations()
        anim.set_state(CatState.IDLE)
        pose = anim.step(1 / 30)
        img = QImage(QSize(128, 128), QImage.Format.Format_ARGB32)
        img.fill(0)
        painter = QPainter(img)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        painter.scale(128 / W * 1.35, 128 / H * 1.35)
        painter.translate(-28.0, -70.0)  # crop to the head
        draw_cat(painter, pose, W)
        painter.end()
        icon_dir = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local/share")) / "icons"
        icon_dir.mkdir(parents=True, exist_ok=True)
        out = icon_dir / "rc-cat.png"
        img.save(str(out))
        return out
    except Exception:
        return Path("/dev/null")


def main() -> None:
    if len(sys.argv) > 1 and sys.argv[1] == "remove":
        remove()
    else:
        install()


if __name__ == "__main__":
    main()
