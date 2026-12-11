"""Procedurally painted sprite sheet for the bundled hero.

No image files ship with the project. Each frame is described by a small
``Pose`` (body offset, leg and arm angles, squash, tint, rotation) and painted
with pygame primitives into its cell of the sheet. The result is an ordinary
sprite sheet surface, so the rest of the program treats it exactly like art
loaded from a PNG (and ``--export-sheet`` writes it out as one).
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import pygame

from ..core import SheetLayout

SKIN = (247, 205, 160)
TUNIC = (64, 132, 214)
TUNIC_DARK = (40, 88, 150)
BOOTS = (70, 52, 40)
HAIR = (110, 64, 36)
BLADE = (224, 232, 240)
HILT = (196, 156, 60)
HURT = (235, 70, 70)
SHADOW = (0, 0, 0, 70)


@dataclass(frozen=True)
class Pose:
    rise: float = 0.0        # pixels the body is lifted off the ground
    lean: float = 0.0        # horizontal shift of torso and head
    legs: tuple[float, float] = (0.0, 0.0)  # leg angles from vertical (radians, + is forward)
    arm: float = 0.2         # sword arm angle from hanging down (radians, + is forward)
    squash: float = 1.0      # vertical scale of the torso (landing/crouch)
    sword: bool = False
    tint: tuple[int, int, int] | None = None
    rotation: int = 0        # degrees, multiples of 90 (the roll)


def _idle(col: int) -> Pose | None:
    if col > 3:
        return None
    return Pose(rise=-0.6 * col, arm=0.15 + 0.03 * col, squash=1.0 - 0.02 * col)


def _walk(col: int) -> Pose:
    phase = col / 8 * math.tau
    swing = 0.55 * math.sin(phase)
    return Pose(rise=1.5 * abs(math.cos(phase)), legs=(swing, -swing), arm=-0.5 * swing, lean=1.0)


ATTACK_ARM = (-0.3, -1.4, -2.3, -0.9, 1.3, 1.7, 1.1, 0.3)
ATTACK_LEAN = (0, -2, -3, 1, 4, 4, 2, 0)


def _attack(col: int) -> Pose:
    stance = 0.25 if 3 <= col <= 6 else 0.1
    return Pose(lean=ATTACK_LEAN[col], arm=ATTACK_ARM[col], legs=(stance, -stance), sword=True)


JUMP_RISE = (0, 3, 5, 6, 5, 2, 0, 0)  # capped so the head stays inside the 48 px cell
JUMP_SQUASH = (0.75, 1.12, 1.06, 1.0, 1.0, 1.06, 0.72, 0.92)
JUMP_TUCK = (0.2, 0.1, 0.5, 0.8, 0.5, 0.15, 0.25, 0.1)


def _jump(col: int) -> Pose:
    tuck = JUMP_TUCK[col]
    return Pose(
        rise=JUMP_RISE[col],
        squash=JUMP_SQUASH[col],
        legs=(tuck, -tuck * 0.6),
        arm=-1.2 if 1 <= col <= 4 else 0.3,
    )


def _hurt_or_roll(col: int) -> Pose:
    if col < 4:
        return Pose(lean=-4 + col, arm=-0.8 + 0.2 * col, tint=HURT if col % 2 == 0 else None)
    return Pose(rise=6, legs=(1.4, 1.2), arm=1.3, squash=0.8, rotation=-90 * (col - 4))


ROW_POSES = (_idle, _walk, _attack, _jump, _hurt_or_roll)


def pose_for(row: int, col: int) -> Pose | None:
    """Pose painted at a sheet cell, or None for a cell the hero leaves empty."""
    if row >= len(ROW_POSES) or col >= 8:
        return None
    return ROW_POSES[row](col)


def _limb(surface: pygame.Surface, color, start, angle: float, length: float, width: int):
    end = (start[0] + math.sin(angle) * length, start[1] + math.cos(angle) * length)
    pygame.draw.line(surface, color, start, end, width)
    return end


def paint_frame(size: tuple[int, int], pose: Pose) -> pygame.Surface:
    """Paint one frame on a transparent surface of ``size``."""
    w, h = size
    frame = pygame.Surface(size, pygame.SRCALPHA)
    unit = h / 48.0                       # the poses are authored for 48 px frames
    ground = h - 4 * unit
    cx = w / 2 + pose.lean * unit

    # The shadow goes on its own layer so the roll can rotate the body without it.
    shadow_w = (18 - pose.rise * 1.5) * unit
    pygame.draw.ellipse(frame, SHADOW, (w / 2 - shadow_w / 2, ground - 2 * unit, shadow_w, 4 * unit))
    body = pygame.Surface(size, pygame.SRCALPHA)

    hip_y = ground - (12 + pose.rise) * unit
    leg_len = 11 * unit
    for angle, shade in zip(pose.legs, (TUNIC_DARK, BOOTS)):
        foot = _limb(body, shade, (cx, hip_y), angle, leg_len, max(2, int(4 * unit)))
        pygame.draw.circle(body, BOOTS, foot, 2.5 * unit)

    torso_h = 14 * unit * pose.squash
    torso = pygame.Rect(0, 0, int(12 * unit), int(torso_h))
    torso.midbottom = (int(cx), int(hip_y + 2 * unit))
    pygame.draw.rect(body, pose.tint or TUNIC, torso, border_radius=int(3 * unit))

    head_c = (cx + 1 * unit, torso.top - 5 * unit)
    pygame.draw.circle(body, pose.tint or SKIN, head_c, 6 * unit)
    pygame.draw.arc(body, HAIR, (head_c[0] - 6 * unit, head_c[1] - 6 * unit, 12 * unit, 12 * unit),
                    0.3, math.pi - 0.1, max(2, int(3 * unit)))
    pygame.draw.circle(body, (30, 30, 40), (head_c[0] + 2.5 * unit, head_c[1]), 1.2 * unit)

    shoulder = (cx + 1 * unit, torso.top + 3 * unit)
    hand = _limb(body, pose.tint or SKIN, shoulder, pose.arm, 9 * unit, max(2, int(3 * unit)))
    if pose.sword:
        tip = _limb(body, BLADE, hand, pose.arm + 0.35, 16 * unit, max(2, int(2.5 * unit)))
        guard = (math.cos(pose.arm) * 3 * unit, -math.sin(pose.arm) * 3 * unit)
        pygame.draw.line(body, HILT, (hand[0] - guard[0], hand[1] - guard[1]),
                         (hand[0] + guard[0], hand[1] + guard[1]), max(2, int(2 * unit)))
        pygame.draw.circle(body, BLADE, tip, 1 * unit)

    if pose.rotation:
        # Rotate about the frame centre and re-centre, so non-square frames keep their size.
        body = pygame.transform.rotate(body, pose.rotation)
    frame.blit(body, body.get_rect(center=(w // 2, h // 2)))
    return frame


def build_sheet(layout: SheetLayout) -> pygame.Surface:
    """Paint every cell of ``layout`` with the hero's poses; unused cells stay transparent."""
    sheet = pygame.Surface(layout.image_size, pygame.SRCALPHA)
    for index in range(layout.frame_count):
        col, row = layout.cell(index)
        pose = pose_for(row, col)
        if pose is None:
            continue
        rect = layout.frame_rect(index)
        sheet.blit(paint_frame((rect.w, rect.h), pose), (rect.x, rect.y))
    return sheet
