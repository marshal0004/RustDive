"""RC's cat: original vector art, drawn with QPainter at any size.

One draw_cat() call paints the whole character from a Pose, so every state
and animation is just numbers changing over time — no image files, nothing
borrowed from anyone. The look (white cat, round black sunglasses, black
"rc" shirt) follows the user's reference, but every path here is ours.
"""

from __future__ import annotations

import math
from PySide6.QtCore import QPointF, QRectF, Qt
from rc.cat.pose import Pose
from PySide6.QtGui import (
    QBrush,
    QColor,
    QFont,
    QPainter,
    QPainterPath,
    QPen,
    QRadialGradient,
)

W, H = 200.0, 220.0
"""The design grid draw_cat() paints into, before scaling to `size`."""

FUR = QColor(250, 250, 252)
FUR_SHADE = QColor(226, 226, 232)
PINK = QColor(255, 138, 150)
INK = QColor(28, 28, 34)
SHIRT = QColor(24, 24, 30)
SHIRT_TEXT = QColor(250, 250, 252)
OUTLINE = QColor(60, 60, 70)


def draw_cat(painter: QPainter, pose: Pose, size: float) -> None:
    """Paint the cat into `size` x `size * H / W` device units."""
    painter.save()
    scale = size / W
    painter.scale(scale, scale)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)

    bounce_y = -abs(pose.bounce) * 14.0
    painter.translate(0.0, bounce_y)

    body_center = QPointF(100.0, 156.0 + pose.breath * 2.0)
    _tail(painter, pose, body_center)
    _body(painter, pose, body_center)
    _shirt(painter, body_center)
    _paws(painter, pose, body_center)
    if pose.wave > 0.05:
        _wave_arm(painter, pose, body_center)
    _head(painter, pose, body_center)
    if pose.zzz > 0.05:
        _zzz(painter, pose)

    painter.restore()


def _part_pen(width: float = 2.2) -> QPen:
    pen = QPen(OUTLINE, width)
    pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
    pen.setCapStyle(Qt.PenCapStyle.RoundCap)
    return pen


def _fur_brush() -> QBrush:
    grad = QRadialGradient(QPointF(88.0, 120.0), 110.0)
    grad.setColorAt(0.0, FUR)
    grad.setColorAt(1.0, FUR_SHADE)
    return QBrush(grad)


def _head(painter: QPainter, pose: Pose, body_center: QPointF) -> None:
    head = QPointF(100.0, 80.0 - pose.head_lift - pose.breath * 2.0)
    painter.save()
    painter.translate(head)
    painter.rotate(pose.head_tilt)

    _ear(painter, pose.ear_l, side=-1.0)
    _ear(painter, pose.ear_r, side=1.0)

    painter.setPen(_part_pen())
    painter.setBrush(_fur_brush())
    painter.drawEllipse(QPointF(0.0, 0.0), 38.0, 35.0)

    _muzzle(painter, pose)
    _whiskers(painter, pose)
    _eyes_glasses(painter, pose)  # the glasses cover the whisker roots
    painter.restore()


def _ear(painter: QPainter, perk: float, side: float) -> None:
    """One triangle ear with a pink inner, mirrored cleanly around its base."""
    painter.save()
    painter.translate(side * 26.0, -22.0)
    painter.rotate(side * (-8.0 - perk * 26.0))
    painter.scale(side, 1.0)  # draw the canonical right ear for both sides
    path = QPainterPath(QPointF(-12.0, 8.0))
    path.quadTo(-14.0, -16.0, 0.0, -26.0)
    path.quadTo(11.0, -9.0, 12.0, 8.0)
    path.closeSubpath()
    painter.setPen(_part_pen())
    painter.setBrush(_fur_brush())
    painter.drawPath(path)
    inner = QPainterPath(QPointF(-4.5, -3.0))
    inner.quadTo(-2.0, -17.0, 4.5, -3.0)
    inner.closeSubpath()
    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(PINK)
    painter.drawPath(inner)
    painter.restore()


def _eyes_glasses(painter: QPainter, pose: Pose) -> None:
    tip = pose.glasses  # 0 worn .. 1 tipped down
    centers = (QPointF(-16.0, 2.0), QPointF(16.0, 2.0))
    down = tip * 14.0

    # Eyes: they stay put while the glasses slide down the nose.
    if tip > 0.15:
        painter.setPen(Qt.PenStyle.NoPen)
        for center in centers:
            eye = QPointF(center.x(), center.y() - 4.0)
            painter.setBrush(FUR)
            painter.drawEllipse(eye, 7.5, 7.5)
            if pose.blink < 0.85:
                painter.setBrush(INK)
                painter.drawEllipse(
                    QPointF(eye.x() + pose.look[0] * 3.0, eye.y() + pose.look[1] * 2.0),
                    3.4,
                    3.4,
                )
                painter.setBrush(FUR)
            else:
                painter.setPen(QPen(OUTLINE, 2.0))
                painter.drawLine(
                    QPointF(eye.x() - 6.0, eye.y()), QPointF(eye.x() + 6.0, eye.y())
                )
                painter.setPen(Qt.PenStyle.NoPen)
            if pose.surprised > 0.3:
                painter.setBrush(FUR)
                painter.drawEllipse(eye, 9.0, 9.0)
                painter.setBrush(INK)
                painter.drawEllipse(eye, 4.2, 4.2)
                painter.setBrush(FUR)

    # The sunglasses: two rounds and a bridge, slid down the nose when
    # `tip`. Pure translation: both lenses drop the same amount, so the
    # eyes peek over the rims evenly.
    painter.save()
    painter.setPen(_part_pen(2.6))
    painter.setBrush(QBrush(INK))
    for center in centers:
        painter.drawEllipse(QPointF(center.x(), center.y() + down), 12.5, 12.5)
        shine = QPainterPath(QPointF(center.x() - 6.0, center.y() + down - 4.0))
        shine.lineTo(QPointF(center.x() - 1.0, center.y() + down - 9.0))
        painter.setPen(QPen(QColor(120, 120, 135), 2.4))
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawPath(shine)
        painter.setPen(_part_pen(2.6))
        painter.setBrush(QBrush(INK))
    painter.setPen(QPen(INK, 3.4))
    painter.drawLine(
        QPointF(centers[0].x() + 12.0, centers[0].y() + down),
        QPointF(centers[1].x() - 12.0, centers[1].y() + down),
    )
    painter.drawLine(
        QPointF(centers[0].x() - 11.0, centers[0].y() + down + 3.0),
        QPointF(-36.0, -6.0),
    )
    painter.drawLine(
        QPointF(centers[1].x() + 11.0, centers[1].y() + down + 3.0),
        QPointF(36.0, -6.0),
    )
    painter.restore()


def _muzzle(painter: QPainter, pose: Pose) -> None:
    nose = QPointF(0.0, 16.0)
    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(PINK)
    path = QPainterPath(QPointF(-4.2, nose.y() - 1.0))
    path.lineTo(QPointF(4.2, nose.y() - 1.0))
    path.lineTo(QPointF(0.0, nose.y() + 4.0))
    path.closeSubpath()
    painter.drawPath(path)

    painter.setPen(QPen(OUTLINE, 2.0))
    painter.setBrush(Qt.BrushStyle.NoBrush)
    if pose.mouth > 0.1 or pose.surprised > 0.3:
        # Talking: the mouth's height follows pose.mouth, its width pose.mouth_wide
        # (grins pull wide, "o" vowels round, everything else an oval).
        open_h = 3.0 + pose.mouth * 13.0 + pose.surprised * 5.0
        open_w = max(3.0, 6.0 + pose.mouth_wide * 9.0)
        painter.setBrush(PINK.darker(140))
        painter.drawEllipse(QPointF(0.0, nose.y() + 9.0), open_w, open_h)
        # a hint of tongue in a wide-open mouth
        if open_h > 10.0:
            painter.setBrush(PINK.darker(170))
            painter.drawEllipse(QPointF(0.0, nose.y() + 9.0 + open_h * 0.45), open_w * 0.55, open_h * 0.4)
        painter.setBrush(Qt.BrushStyle.NoBrush)
    else:
        painter.drawLine(QPointF(0.0, nose.y() + 4.0), QPointF(0.0, nose.y() + 8.0))
        painter.drawArc(QRectF(-8.0, nose.y() + 4.0, 16.0, 8.0), 180 * 16, 180 * 16)


def _whiskers(painter: QPainter, pose: Pose) -> None:
    painter.setPen(QPen(QColor(120, 120, 130), 1.6))
    flick = pose.whisker
    for side in (-1.0, 1.0):
        for row, dx in ((0, 12.0), (1, 14.0), (2, 12.0)):
            lift = flick * (2.0 if row == 1 else -2.0)
            painter.drawLine(
                QPointF(side * 20.0, 14.0 + row * 4.0),
                QPointF(side * (20.0 + dx), 12.0 + row * 4.0 + lift),
            )


def _body(painter: QPainter, pose: Pose, center: QPointF) -> None:
    swell = pose.breath * 3.0
    painter.setPen(_part_pen())
    painter.setBrush(_fur_brush())
    painter.drawEllipse(center, 52.0 + swell, 46.0 - pose.breath * 1.0)


def _shirt(painter: QPainter, center: QPointF) -> None:
    """The black shirt with 'rc': a chest garment, hem above the knees."""
    path = QPainterPath(QPointF(center.x() - 47.0, center.y() - 4.0))
    path.quadTo(
        QPointF(center.x(), center.y() - 16.0), QPointF(center.x() + 47.0, center.y() - 4.0)
    )
    path.quadTo(
        QPointF(center.x() + 49.0, center.y() + 14.0), QPointF(center.x() + 42.0, center.y() + 26.0)
    )
    path.lineTo(QPointF(center.x() - 42.0, center.y() + 26.0))
    path.quadTo(
        QPointF(center.x() - 49.0, center.y() + 14.0), QPointF(center.x() - 47.0, center.y() - 4.0)
    )
    painter.setPen(_part_pen(2.0))
    painter.setBrush(QBrush(SHIRT))
    painter.drawPath(path)

    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(QBrush(SHIRT_TEXT))
    rect = QRectF(center.x() - 30.0, center.y() - 2.0, 60.0, 22.0)
    painter.save()
    f = QFont("DejaVu Sans")
    f.setBold(True)
    f.setPixelSize(19)
    painter.setFont(f)
    painter.drawText(rect, Qt.AlignmentFlag.AlignCenter, "rc")
    painter.restore()


def _paws(painter: QPainter, pose: Pose, center: QPointF) -> None:
    """Forelegs under the paws, so the feet visibly belong to the body."""
    lift = abs(pose.tap) * 5.0
    painter.setPen(_part_pen(2.0))
    painter.setBrush(_fur_brush())
    for paw_x, paw_y in (
        (center.x() - 20.0, center.y() + 42.0),
        (center.x() + 20.0, center.y() + 42.0 - lift),
    ):
        # leg: a short column from the shirt's hem down to the paw
        painter.drawRoundedRect(QRectF(paw_x - 8.0, paw_y - 17.0, 16.0, 17.0), 7.0, 7.0)
        painter.drawEllipse(QPointF(paw_x, paw_y), 12.5, 9.0)
    for paw_x, paw_y in (
        (center.x() - 20.0, center.y() + 42.0),
        (center.x() + 20.0, center.y() + 42.0 - lift),
    ):
        painter.setPen(QPen(PINK.darker(120), 1.8))
        for line in (-5.0, 0.0, 5.0):
            painter.drawLine(
                QPointF(paw_x + line * 0.4, paw_y - 5.0),
                QPointF(paw_x + line, paw_y + 3.0),
            )
        painter.setPen(_part_pen(2.0))


def _wave_arm(painter: QPainter, pose: Pose, center: QPointF) -> None:
    """The right paw raised, waving with `wave`."""
    painter.save()
    shoulder = QPointF(center.x() + 34.0, center.y() - 8.0)
    painter.translate(shoulder)
    wig = pose.wave
    painter.rotate(-70.0 * pose.wave + wig * 14.0)
    painter.setPen(_part_pen(2.0))
    painter.setBrush(_fur_brush())
    painter.drawRoundedRect(QRectF(-7.0, -6.0, 14.0, 34.0), 7.0, 7.0)
    painter.drawEllipse(QPointF(0.0, -8.0), 9.0, 9.0)
    painter.setPen(QPen(PINK.darker(120), 1.8))
    painter.drawLine(QPointF(-3.0, -12.0), QPointF(-4.0, -16.0))
    painter.drawLine(QPointF(0.0, -13.0), QPointF(0.0, -17.0))
    painter.drawLine(QPointF(3.0, -12.0), QPointF(4.0, -16.0))
    painter.restore()


def _tail(painter: QPainter, pose: Pose, center: QPointF) -> None:
    """A gentle S-curve tail, stroked twice so it has an outline like every part."""
    sway = pose.breath * 6.0
    wag = 0.0
    if pose.wave > 0.05:  # happy: the tail flicks too
        wag = math.sin(pose.breath * 9.0) * 4.0
    path = QPainterPath(QPointF(center.x() + 46.0, center.y() + 20.0))
    path.cubicTo(
        QPointF(center.x() + 82.0 + sway + wag, center.y() + 26.0),
        QPointF(center.x() + 84.0 + sway * 1.5 + wag, center.y() - 4.0),
        QPointF(center.x() + 60.0 + sway * 1.8 + wag, center.y() - 10.0),
    )
    painter.setBrush(Qt.BrushStyle.NoBrush)
    painter.setPen(QPen(OUTLINE, 15.0))   # outline pass
    painter.drawPath(path)
    painter.setPen(QPen(FUR, 11.0))       # fur pass
    painter.drawPath(path)
    painter.setPen(QPen(OUTLINE, 1.6))
    painter.setBrush(QBrush(FUR))
    painter.drawEllipse(QPointF(center.x() + 60.0 + sway * 1.8 + wag, center.y() - 10.0), 6.0, 6.0)


def _zzz(painter: QPainter, pose: Pose) -> None:
    """Three z's floating up, growing and fading with the phase."""
    painter.setPen(Qt.PenStyle.NoPen)
    f = QFont("DejaVu Sans")
    f.setBold(True)
    painter.setFont(f)
    for i in range(3):
        t = (pose.zzz + i * 0.33) % 1.0
        size = 8.0 + t * 8.0
        f.setPixelSize(int(size))
        painter.setFont(f)
        color = QColor(120, 120, 140, int(255 * (1.0 - t)))
        painter.setPen(QPen(color))
        painter.drawText(
            QPointF(118.0 + i * 10.0 + t * 6.0, 74.0 - i * 14.0 - t * 18.0), "z"
        )
    painter.setPen(Qt.PenStyle.NoPen)
