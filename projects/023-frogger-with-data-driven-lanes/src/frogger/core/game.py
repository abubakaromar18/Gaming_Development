"""Frogger rules on top of the data-driven lanes.

The game knows nothing about cars or logs by name. It asks each row's lane
two questions: "does anything overlap the frog?" (road) and "is there a
surfaced platform under the frog?" (river). Everything else about a lane comes
from level data, which is what lets a new board be authored as pure JSON.

Rows count up from 0 (the start strip) to ``goal_row``. The frog's column is a
float because river platforms carry it between grid cells.
"""
from __future__ import annotations

import random
from dataclasses import dataclass
from enum import Enum

from .config import GameConfig
from .difficulty import Difficulty
from .lane import Lane
from .level_data import LaneKind, LevelData


class Hop(Enum):
    UP = (0, 1)
    DOWN = (0, -1)
    LEFT = (-1, 0)
    RIGHT = (1, 0)


class Phase(Enum):
    PLAYING = "playing"
    DYING = "dying"        # splat on screen; lanes keep moving; respawn after a delay
    GAME_OVER = "game_over"


class DeathCause(Enum):
    SQUASHED = "squashed"        # hit by road traffic
    DROWNED = "drowned"          # in the water with no platform (or a diving turtle)
    SWEPT_AWAY = "swept away"    # carried off the edge of the screen
    TIMEOUT = "out of time"
    MISSED_HOME = "missed home"  # jumped into the hedge or an occupied bay


# -- events: what happened this tick, for sound, UI, and tests ----------------------


@dataclass(frozen=True, slots=True)
class Hopped:
    column: float
    row: int


@dataclass(frozen=True, slots=True)
class Died:
    cause: DeathCause
    lives_left: int


@dataclass(frozen=True, slots=True)
class HomeReached:
    bay: int
    points: int


@dataclass(frozen=True, slots=True)
class LevelCleared:
    level: int  # the level just finished


@dataclass(frozen=True, slots=True)
class GameOver:
    score: int


Event = Hopped | Died | HomeReached | LevelCleared | GameOver


class Game:
    def __init__(
        self,
        level_data: LevelData,
        rng: random.Random,
        config: GameConfig | None = None,
        start_level: int = 1,
    ) -> None:
        if start_level < 1:
            raise ValueError(f"start_level must be >= 1, got {start_level}")
        self.data = level_data
        self.config = config or GameConfig()
        self.rng = rng
        self.score = 0
        self.lives = self.config.lives
        self.phase = Phase.PLAYING
        self.death_cause: DeathCause | None = None
        self._respawn_timer = 0.0
        self._cooldown = 0.0
        self._start_level(start_level)

    # -- level / life lifecycle ------------------------------------------------------

    def _start_level(self, level: int) -> None:
        self.level = level
        self.difficulty: Difficulty = self.data.difficulty.at(level)
        # Each lane gets its own RNG stream derived from the game seed, so
        # editing one lane's data never reshuffles the traffic in the others.
        self.lanes = [
            Lane(spec, self.data.width, self.difficulty, random.Random(self.rng.getrandbits(64)))
            for spec in self.data.lanes
        ]
        self.homes_filled = [False] * len(self.data.homes)
        self._reset_frog()

    def _reset_frog(self) -> None:
        self.frog_x = float(self.data.width // 2)
        self.frog_row = 0
        self.best_row = 0
        self.time_left = self.difficulty.time_limit
        self.death_cause = None

    def _die(self, cause: DeathCause) -> list[Event]:
        self.lives -= 1
        self.death_cause = cause
        events: list[Event] = [Died(cause, self.lives)]
        if self.lives == 0:
            self.phase = Phase.GAME_OVER
            events.append(GameOver(self.score))
        else:
            self.phase = Phase.DYING
            self._respawn_timer = self.config.respawn_delay
        return events

    # -- input -----------------------------------------------------------------------

    def _hop(self, hop: Hop) -> list[Event]:
        dx, dy = hop.value
        row = self.frog_row + dy
        if row < 0:
            return []
        self._cooldown = self.config.hop_cooldown
        self.frog_row = row
        self.frog_x = min(max(self.frog_x + dx, 0.0), float(self.data.width - 1))
        if self.lanes[row].kind is not LaneKind.RIVER:
            # Back on solid ground the frog re-snaps to the grid, so a long log
            # ride doesn't leave it straddling two road cells.
            self.frog_x = float(round(self.frog_x))
        events: list[Event] = [Hopped(self.frog_x, row)]
        if row > self.best_row:
            self.best_row = row
            self.score += self.config.score_forward
        if row == self.data.goal_row:
            events += self._land_on_goal()
        return events

    def _land_on_goal(self) -> list[Event]:
        center = self.frog_x + 0.5
        for bay, column in enumerate(self.data.homes):
            if abs(center - (column + 0.5)) <= self.config.home_tolerance and not self.homes_filled[bay]:
                self.homes_filled[bay] = True
                points = self.config.score_home + int(self.time_left) * self.config.score_time_bonus
                self.score += points
                events: list[Event] = [HomeReached(bay, points)]
                if all(self.homes_filled):
                    self.score += self.config.score_level_clear
                    events.append(LevelCleared(self.level))
                    self._start_level(self.level + 1)
                else:
                    self._reset_frog()
                return events
        return self._die(DeathCause.MISSED_HOME)

    # -- simulation ------------------------------------------------------------------

    def update(self, dt: float, hop: Hop | None = None) -> list[Event]:
        """Advance ``dt`` seconds, applying at most one hop first."""
        if dt < 0:
            raise ValueError(f"dt must be >= 0, got {dt}")
        if self.phase is Phase.GAME_OVER:
            return []

        events: list[Event] = []
        if self.phase is Phase.DYING:
            for lane in self.lanes:
                lane.update(dt)
            self._respawn_timer -= dt
            if self._respawn_timer <= 0:
                self.phase = Phase.PLAYING
                self._reset_frog()
            return events

        self._cooldown = max(0.0, self._cooldown - dt)
        if hop is not None and self._cooldown == 0.0:
            events += self._hop(hop)
            if self.phase is not Phase.PLAYING:  # missed the bays, maybe game over
                return events

        # Ride: a frog standing on a platform moves with its lane this tick.
        lane = self.lanes[self.frog_row]
        if lane.kind is LaneKind.RIVER and lane.platform_under(self.frog_center) is not None:
            self.frog_x += lane.velocity * dt

        for each in self.lanes:
            each.update(dt)

        self.time_left -= dt
        if self.time_left <= 0:
            self.time_left = 0.0
            return events + self._die(DeathCause.TIMEOUT)
        cause = self._hazard()
        if cause is not None:
            events += self._die(cause)
        return events

    def _hazard(self) -> DeathCause | None:
        lane = self.lanes[self.frog_row]
        if lane.kind is LaneKind.ROAD:
            inset = self.config.hitbox_inset
            if lane.hits(self.frog_x + inset, self.frog_x + 1 - inset):
                return DeathCause.SQUASHED
        elif lane.kind is LaneKind.RIVER:
            if not 0 <= self.frog_center <= self.data.width:
                return DeathCause.SWEPT_AWAY
            if lane.platform_under(self.frog_center) is None:
                return DeathCause.DROWNED
        return None

    @property
    def frog_center(self) -> float:
        return self.frog_x + 0.5
