"""Draws the animator's state: the hero, the sheet with the live frame, and a clip timeline.

The renderer only reads ``Animator`` and ``SheetLayout``. The one piece of
state it owns is ``EventFeed``, the fading labels that make frame events
visible; that is presentation, so it lives here and not in the core.
"""
from __future__ import annotations

from dataclasses import dataclass

import pygame

from ..core import AnimationEvent, Animator, ClipFinished, ClipLooped, FrameEvent, SheetLayout

WIDTH, HEIGHT = 960, 640
BG = (24, 26, 34)
PANEL = (34, 37, 48)
GRID = (58, 62, 78)
TEXT = (226, 230, 240)
DIM = (130, 136, 156)
ACCENT = (255, 204, 64)
CLIP_CELL = (90, 150, 230)
EVENT = (255, 120, 90)
GROUND = (78, 140, 84)

STAGE_SCALE = 6
SHEET_ORIGIN = (520, 44)
TIMELINE = pygame.Rect(32, 524, 896, 44)
EVENT_COLORS = {"hit": (255, 90, 90), "footstep": (190, 190, 150), "land": (150, 220, 255)}


@dataclass
class _Toast:
    text: str
    color: tuple[int, int, int]
    age: float = 0.0


class EventFeed:
    """Recent animation events: floating labels over the hero plus a short log."""

    LIFETIME = 0.9
    LOG_SIZE = 5

    def __init__(self) -> None:
        self.toasts: list[_Toast] = []
        self.log: list[str] = []

    def push(self, events: list[AnimationEvent]) -> None:
        for event in events:
            if isinstance(event, FrameEvent):
                color = EVENT_COLORS.get(event.name, ACCENT)
                self.toasts.append(_Toast(event.name, color))
                line = f"{event.clip}[{event.position}]  {event.name}"
            elif isinstance(event, ClipLooped):
                line = f"{event.clip} looped x{event.count}"
            elif isinstance(event, ClipFinished):
                line = f"{event.clip} finished"
            else:
                continue
            self.log.append(line)
        del self.log[: -self.LOG_SIZE]

    def update(self, dt: float) -> None:
        for toast in self.toasts:
            toast.age += dt
        self.toasts = [t for t in self.toasts if t.age < self.LIFETIME]


class Renderer:
    def __init__(self, screen: pygame.Surface, sheet: pygame.Surface, layout: SheetLayout) -> None:
        self.screen = screen
        self.sheet = sheet
        self.layout = layout
        self.font = pygame.font.Font(None, 22)
        self.big = pygame.font.Font(None, 34)
        self.stage = pygame.Rect(16, 16, 480, 460)

    def draw(self, animator: Animator, feed: EventFeed, hint: str) -> None:
        self.screen.fill(BG)
        self._draw_stage(animator, feed)
        self._draw_sheet(animator)
        self._draw_timeline(animator)
        self._draw_hud(animator, feed, hint)

    def _text(self, text: str, pos, color=TEXT, font=None) -> None:
        self.screen.blit((font or self.font).render(text, True, color), pos)

    def _draw_stage(self, animator: Animator, feed: EventFeed) -> None:
        pygame.draw.rect(self.screen, PANEL, self.stage, border_radius=8)
        ground_y = self.stage.bottom - 48
        pygame.draw.line(self.screen, GROUND, (self.stage.left + 16, ground_y), (self.stage.right - 16, ground_y), 3)

        rect = self.layout.frame_rect(animator.sheet_frame)
        frame = self.sheet.subsurface(pygame.Rect(rect.x, rect.y, rect.w, rect.h))
        # Nearest-neighbour scaling keeps the pixel art crisp.
        big = pygame.transform.scale(frame, (rect.w * STAGE_SCALE, rect.h * STAGE_SCALE))
        dest = big.get_rect(midbottom=(self.stage.centerx, ground_y + 4 * STAGE_SCALE))
        self.screen.blit(big, dest)

        for i, toast in enumerate(feed.toasts):
            t = toast.age / EventFeed.LIFETIME
            label = self.big.render(toast.text, True, toast.color)
            label.set_alpha(int(255 * (1 - t)))
            y = dest.top + 10 - 50 * t - 26 * i
            self.screen.blit(label, label.get_rect(midbottom=(self.stage.centerx, y)))

    def _draw_sheet(self, animator: Animator) -> None:
        ox, oy = SHEET_ORIGIN
        self._text("sprite sheet", (ox, oy - 24), DIM)
        w, h = self.layout.image_size
        pygame.draw.rect(self.screen, PANEL, (ox, oy, w, h))
        self.screen.blit(self.sheet, (ox, oy))
        clip_frames = set(animator.clip.frames)
        for index in range(self.layout.frame_count):
            r = self.layout.frame_rect(index)
            color = CLIP_CELL if index in clip_frames else GRID
            pygame.draw.rect(self.screen, color, (ox + r.x, oy + r.y, r.w, r.h), 1)
        r = self.layout.frame_rect(animator.sheet_frame)
        pygame.draw.rect(self.screen, ACCENT, (ox + r.x - 1, oy + r.y - 1, r.w + 2, r.h + 2), 3)

    def _draw_timeline(self, animator: Animator) -> None:
        clip = animator.clip
        total = sum(clip.durations)
        x = float(TIMELINE.left)
        self._text(f"timeline: {clip.name}  ({clip.mode.value}, {total * 1000:.0f} ms of frames)",
                   (TIMELINE.left, TIMELINE.top - 24), DIM)
        playhead_x = None
        for position, duration in enumerate(clip.durations):
            width = TIMELINE.width * duration / total
            cell = pygame.Rect(int(x), TIMELINE.top, max(1, int(width) - 2), TIMELINE.height)
            current = position == animator.position
            pygame.draw.rect(self.screen, CLIP_CELL if current else PANEL, cell, border_radius=4)
            pygame.draw.rect(self.screen, GRID, cell, 1, border_radius=4)
            self._text(str(clip.frames[position]), (cell.x + 6, cell.y + 4), TEXT if current else DIM)
            for j, name in enumerate(clip.events.get(position, ())):
                color = EVENT_COLORS.get(name, EVENT)
                pygame.draw.polygon(self.screen, color, [(cell.x + 4, cell.bottom), (cell.x + 12, cell.bottom),
                                                          (cell.x + 8, cell.bottom - 8)])
                self._text(name, (cell.x + 2, cell.bottom + 6 + 18 * j), color)
            if current:
                fraction = min(animator.time_in_frame / duration, 1.0)
                playhead_x = cell.x + fraction * cell.width
            x += width
        if playhead_x is not None:
            pygame.draw.line(self.screen, ACCENT, (playhead_x, TIMELINE.top - 6), (playhead_x, TIMELINE.bottom + 6), 3)

    def _draw_hud(self, animator: Animator, feed: EventFeed, hint: str) -> None:
        ox = SHEET_ORIGIN[0]
        y = SHEET_ORIGIN[1] + self.layout.image_size[1] + 16
        clip = animator.clip
        state = "finished" if animator.finished else ("paused" if animator.paused else "playing")
        lines = [
            f"clip {clip.name}   mode {clip.mode.value}   next {clip.next or '-'}",
            (f"position {animator.position}/{len(clip.frames) - 1}   sheet frame {animator.sheet_frame}"
             f"   cycle {animator.normalized_time:4.0%}"),
            f"speed x{animator.speed:.2f}   {state}",
        ]
        for i, line in enumerate(lines):
            self._text(line, (ox, y + 20 * i))
        self._text("event log (newest first)", (ox, y + 72), DIM)
        for i, line in enumerate(reversed(feed.log)):
            self._text(line, (ox + 12, y + 92 + 18 * i), EVENT if i == 0 else DIM)
        self._text(hint, (TIMELINE.left, HEIGHT - 28), DIM)
