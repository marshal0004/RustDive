"""The cat window: frameless, always on top, draggable, with a speech bubble.

Qt paints the whole widget itself (a rounded transparent window); there is
no title bar. Dragging moves it, double-click quits, right-click opens a
tiny menu (mute, quit). The bubble shows the last transcript and reply.
"""

from __future__ import annotations

from PySide6.QtCore import QMimeData, QObject, QPoint, QPointF, QRectF, Qt, QTimer, Signal
from PySide6.QtGui import (
    QAction,
    QBrush,
    QColor,
    QFont,
    QIcon,
    QMouseEvent,
    QPainter,
    QPainterPath,
    QPen,
    QPixmap,
)
from PySide6.QtWidgets import QMenu, QSystemTrayIcon, QWidget

from rc.cat.art import H, W, Pose, draw_cat
from rc.cat.states import Animations, CatState

BUBBLE_MAX_CHARS = 140
"""Keep it a quip, not a teleprompter."""


class CatWindow(QWidget):
    """The on-screen cat. Voice events arrive as signals; paint never blocks."""

    heard = Signal(str)          # a final transcript, typed from a menu or test
    wants_mute = Signal(bool)    # the tray/menu mute toggle

    def __init__(self, size: float = 170.0, parent: QWidget | None = None) -> None:
        super().__init__(
            parent,
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint
            | Qt.WindowType.Tool,
        )
        self._size = size
        self._anim = Animations()
        self._drag_from: QPointF | None = None
        self._drag_moved = False
        self._bubble: tuple[str, str] | None = None   # (title, text)
        self._bubble_until = 0.0

        self.setWindowTitle("rc")
        self._compute_geometry()
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)

        # ~30 fps: smooth animation, near-zero idle CPU on modern machines.
        self._clock = QTimer(self)
        self._clock.timeout.connect(self._tick)
        self._clock.start(33)

        self._t = 0.0
        self._last = self._now()
        self._pose_cache: Pose | None = None

        self._mute_action: QAction | None = None
        self._tray: QSystemTrayIcon | None = None

    # ---- geometry and painting ----

    def _compute_geometry(self) -> None:
        self.setFixedSize(int(self._size), int(self._size * H / W) + 26)

    def _bubble_height(self) -> float:
        if not self._bubble:
            return 0.0
        return 46.0

    def paintEvent(self, event) -> None:  # noqa: N802 (Qt naming)
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        pose = self._pose_cache
        if pose is None:
            return

        painter.save()
        painter.translate(0.0, 26.0 + self._bubble_height())
        draw_cat(painter, pose, self._size)
        painter.restore()

        self._draw_bubble(painter, self._t)

    def _tick(self) -> None:
        from time import monotonic

        now = monotonic()
        dt = min(0.2, now - self._last)
        self._last = now
        self._t += dt
        self._pose_cache = self._anim.step(dt)
        if self._bubble and self._t > self._bubble_until:
            self._bubble = None
        self.update()

    # ---- public: what the voice loop tells the cat ----

    def show_state(self, state: CatState) -> None:
        self._anim.set_state(state)

    def show_heard(self, text: str, live: bool = False) -> None:
        """Show a transcript in the bubble.

        live: the text is still growing (a partial); it says "hearing…" instead
        of "you said", never times out on its own — the next partial, the final
        or the idle state replaces it — and it does not claim the addressed
        animation, which belongs to the finished sentence.
        """
        self._bubble = ("hearing…" if live else "you said", text[:BUBBLE_MAX_CHARS])
        self._bubble_until = float("inf") if live else self._t + 5.0
        if not live:
            self._anim.set_state(CatState.ADDRESSED)

    def clear_bubble(self) -> None:
        """Drop what the bubble holds; a live partial ends when speech does."""
        self._bubble = None

    def show_reply(self, text: str) -> None:
        self._bubble = ("rc", text[:BUBBLE_MAX_CHARS])
        self._bubble_until = self._t + max(4.0, min(9.0, len(text) * 0.05))
        self._anim.set_state(CatState.SPEAKING)

    def show_level(self, level: float) -> None:
        self._anim.sound(level)

    def set_speaking(self, speaking: bool) -> None:
        self._anim.mouth_energy(speaking)

    # ---- interactions ----

    def mousePressEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.LeftButton:
            self._drag_from = event.globalPosition()
            self._drag_moved = False
        elif event.button() == Qt.MouseButton.RightButton:
            self._open_menu(event.globalPosition().toPoint())

    def mouseMoveEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        if self._drag_from is not None:
            to = event.globalPosition()
            self.move(
                self.pos() + (to - self._drag_from).toPoint()
            )
            self._drag_from = to
            self._drag_moved = True

    def mouseReleaseEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        if (
            event.button() == Qt.MouseButton.LeftButton
            and self._drag_from is not None
            and not self._drag_moved
        ):
            self._anim.poke()  # a click without a drag pokes the cat
        self._drag_from = None

    def mouseDoubleClickEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        self.close()

    def _open_menu(self, at: QPoint) -> None:
        menu = QMenu(self)
        if self._mute_action is None:
            self._mute_action = QAction("Mute the microphone", self)
            self._mute_action.setCheckable(True)
            self._mute_action.toggled.connect(self.wants_mute)
        menu.addAction(self._mute_action)
        menu.addSeparator()
        quit_action = menu.addAction("Quit rc")
        quit_action.triggered.connect(self.close)
        menu.exec(at)

    def attach_tray(self, icon_pixmap: QPixmap) -> None:
        """Live in the system tray too, so it can be muted or reopened."""
        self._tray = QSystemTrayIcon(QIcon(icon_pixmap), self)
        menu = QMenu()
        show_action = menu.addAction("Show rc")
        show_action.triggered.connect(self.show)
        if self._mute_action is None:
            self._mute_action = QAction("Mute the microphone", self)
            self._mute_action.setCheckable(True)
            self._mute_action.toggled.connect(self.wants_mute)
        menu.addAction(self._mute_action)
        menu.addSeparator()
        quit_action = menu.addAction("Quit rc")
        quit_action.triggered.connect(self.close)
        self._tray.setContextMenu(menu)
        self._tray.setToolTip("rc is listening")
        self._tray.show()

    # ---- internals ----

    def _now(self) -> float:
        from time import monotonic

        return monotonic()

    def _draw_bubble(self, painter: QPainter, now: float) -> None:
        if not self._bubble:
            return
        title, text = self._bubble
        w = float(self.width())
        h = self._bubble_height()
        path = QPainterPath(QPointF(14.0, 2.0))
        path.lineTo(QPointF(w - 14.0, 2.0))
        path.quadTo(QPointF(w - 2.0, 2.0), QPointF(w - 2.0, 14.0))
        path.lineTo(QPointF(w - 2.0, h - 14.0))
        path.quadTo(QPointF(w - 2.0, h - 2.0), QPointF(w - 14.0, h - 2.0))
        path.lineTo(QPointF(56.0, h - 2.0))
        path.lineTo(QPointF(40.0, h + 8.0))      # the tail pointing at the cat
        path.lineTo(QPointF(42.0, h - 2.0))
        path.lineTo(QPointF(14.0, h - 2.0))
        path.quadTo(QPointF(2.0, h - 2.0), QPointF(2.0, h - 14.0))
        path.lineTo(QPointF(2.0, 14.0))
        path.quadTo(QPointF(2.0, 2.0), QPointF(14.0, 2.0))

        painter.setPen(QPen(QColor(60, 60, 70), 1.5))
        painter.setBrush(QBrush(QColor(255, 255, 255, 242)))
        painter.drawPath(path)

        painter.setPen(QPen(QColor(120, 120, 130)))
        f = QFont("DejaVu Sans")
        f.setPixelSize(11)
        painter.setFont(f)
        painter.drawText(QRectF(8.0, 4.0, w - 16.0, 14.0), 0, title)
        painter.setPen(QPen(QColor(28, 28, 34)))
        f.setBold(True)
        painter.setFont(f)
        painter.drawText(QRectF(8.0, 18.0, w - 16.0, h - 20.0), 0, text)
