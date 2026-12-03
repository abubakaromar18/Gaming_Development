"""Procedural pygame drawing. Reads game state; never mutates it.

Sprites are chosen by the lane's ``sprite`` string from the level data. An
unknown sprite name still draws (as a plain block in the lane's palette), so a
designer can prototype a new lane type before anyone draws it.
"""
from __future__ import annotations

import pygame

from ..core import Game, Lane, LaneKind, Mover, Phase

GRASS = (46, 110, 52)
GRASS_DARK = (38, 92, 44)
ROAD = (40, 40, 46)
ROAD_LINE = (200, 190, 120)
WATER = (24, 56, 120)
WATER_LIGHT = (44, 86, 160)
HEDGE = (24, 70, 32)
BAY = (16, 40, 80)
FROG = (120, 220, 80)
FROG_DARK = (50, 120, 40)
LOG = (122, 78, 40)
LOG_RING = (160, 112, 64)
TURTLE = (52, 150, 96)
TURTLE_SHELL = (34, 100, 64)
SPLAT = (230, 60, 60)
TEXT = (235, 235, 240)
HUD_BG = (12, 12, 18)
TIMER_OK = (120, 220, 80)
TIMER_LOW = (230, 80, 60)

VEHICLE_COLORS = {
    "car": (230, 200, 60),
    "racecar": (230, 80, 200),
    "tractor": (90, 200, 220),
    "truck": (230, 230, 230),
}
FALLBACK = (200, 120, 60)


class Renderer:
    def __init__(self, surface: pygame.Surface, cell: int) -> None:
        self.surface = surface
        self.cell = cell
        self.font = pygame.font.Font(None, max(18, cell // 2))
        self.big = pygame.font.Font(None, cell)

    def _row_y(self, game: Game, row: int) -> int:
        # One HUD row on top; row 0 (start) is at the bottom of the window.
        return (game.data.rows - row) * self.cell

    def _rect(self, game: Game, x: float, row: int, length: float, pad: float = 0.0) -> pygame.Rect:
        c = self.cell
        return pygame.Rect(
            round((x + pad) * c),
            round(self._row_y(game, row) + pad * c),
            max(1, round((length - 2 * pad) * c)),
            max(1, round((1 - 2 * pad) * c)),
        )

    def draw(self, game: Game) -> None:
        self.surface.fill(HUD_BG)
        for row, lane in enumerate(game.lanes):
            self._lane_background(game, row, lane)
            for mover in lane.movers:
                self._mover(game, row, lane, mover)
        self._frog(game)
        self._hud(game)

    # -- terrain ---------------------------------------------------------------------

    def _lane_background(self, game: Game, row: int, lane: Lane) -> None:
        rect = self._rect(game, 0, row, game.data.width)
        c = self.cell
        if lane.kind is LaneKind.SAFE:
            pygame.draw.rect(self.surface, GRASS, rect)
            for col in range(0, game.data.width, 2):
                pygame.draw.rect(self.surface, GRASS_DARK, self._rect(game, col, row, 1, 0.3))
        elif lane.kind is LaneKind.ROAD:
            pygame.draw.rect(self.surface, ROAD, rect)
            for col in range(game.data.width):
                dash = pygame.Rect(col * c + c // 4, rect.top, c // 2, max(2, c // 16))
                pygame.draw.rect(self.surface, ROAD_LINE, dash)
        elif lane.kind is LaneKind.RIVER:
            pygame.draw.rect(self.surface, WATER, rect)
            # Ripples scroll with the current so the flow direction reads at a glance.
            offset = (lane.clock * lane.velocity * 0.5) % 2
            for col in range(-2, game.data.width + 2, 2):
                ripple = self._rect(game, col + offset, row, 0.8, 0.4)
                pygame.draw.rect(self.surface, WATER_LIGHT, ripple, border_radius=c // 8)
        else:
            pygame.draw.rect(self.surface, HEDGE, rect)
            for bay, column in enumerate(game.data.homes):
                pygame.draw.rect(self.surface, BAY, self._rect(game, column, row, 1, 0.05))
                if game.homes_filled[bay]:
                    self._frog_shape(self._rect(game, column, row, 1, 0.15))

    # -- movers ----------------------------------------------------------------------

    def _mover(self, game: Game, row: int, lane: Lane, m: Mover) -> None:
        sprite = lane.spec.sprite
        c = self.cell
        if sprite == "log":
            rect = self._rect(game, m.x, row, m.length, 0.12)
            pygame.draw.rect(self.surface, LOG, rect, border_radius=c // 3)
            for i in range(int(m.length)):
                center = (round((m.x + i + 0.5) * c), rect.centery)
                pygame.draw.circle(self.surface, LOG_RING, center, c // 8, 2)
        elif sprite == "turtle":
            if lane.is_submerged(m):
                return
            warning = lane.is_about_to_dive(m)
            # Blink during the warning window: the classic "these are about to sink" tell.
            if warning and int(lane.clock * 8) % 2 == 0:
                return
            for i in range(int(m.length)):
                center = (round((m.x + i + 0.5) * c), self._row_y(game, row) + c // 2)
                pygame.draw.circle(self.surface, TURTLE, center, int(c * 0.42))
                pygame.draw.circle(self.surface, TURTLE_SHELL, center, int(c * 0.28))
        else:
            color = VEHICLE_COLORS.get(sprite, FALLBACK)
            rect = self._rect(game, m.x, row, m.length, 0.12)
            pygame.draw.rect(self.surface, color, rect, border_radius=c // 6)
            # Windshield on the leading edge shows which way traffic flows.
            w = max(2, c // 6)
            lead = rect.right - w * 2 if lane.velocity > 0 else rect.left + w
            pygame.draw.rect(self.surface, HUD_BG, pygame.Rect(lead, rect.top + w, w, rect.height - 2 * w))

    # -- frog ------------------------------------------------------------------------

    def _frog_shape(self, rect: pygame.Rect, color=FROG) -> None:
        pygame.draw.ellipse(self.surface, color, rect)
        eye = max(2, rect.width // 6)
        for ex in (rect.left + rect.width // 4, rect.right - rect.width // 4):
            pygame.draw.circle(self.surface, FROG_DARK, (ex, rect.top + eye), eye)

    def _frog(self, game: Game) -> None:
        rect = self._rect(game, game.frog_x, game.frog_row, 1, 0.12)
        if game.phase is Phase.PLAYING:
            self._frog_shape(rect)
            return
        pygame.draw.line(self.surface, SPLAT, rect.topleft, rect.bottomright, 4)
        pygame.draw.line(self.surface, SPLAT, rect.topright, rect.bottomleft, 4)

    # -- HUD -------------------------------------------------------------------------

    def _hud(self, game: Game) -> None:
        c = self.cell
        width_px = game.data.width * c
        d = game.difficulty
        text = (
            f"SCORE {game.score}   LIVES {game.lives}   LEVEL {game.level}   "
            f"speed x{d.speed_scale:.2f}  traffic gap x{d.road_gap_scale:.2f}"
        )
        self.surface.blit(self.font.render(text, True, TEXT), (8, 6))
        fraction = game.time_left / d.time_limit
        bar = pygame.Rect(8, c - c // 4 - 4, round((width_px - 16) * fraction), c // 4)
        pygame.draw.rect(self.surface, TIMER_OK if fraction > 0.25 else TIMER_LOW, bar)

        message = None
        if game.phase is Phase.GAME_OVER:
            message = "GAME OVER - press R"
        elif game.phase is Phase.DYING and game.death_cause is not None:
            message = game.death_cause.value.upper()
        if message:
            label = self.big.render(message, True, TEXT)
            mid_y = self._row_y(game, game.data.rows // 2) + c // 2
            box = label.get_rect(center=(width_px // 2, mid_y)).inflate(24, 12)
            pygame.draw.rect(self.surface, HUD_BG, box)
            self.surface.blit(label, label.get_rect(center=box.center))
