"""Difficulty as a curve of keyframes instead of if-statements.

Designers list a few (level, knobs) points; every level in between is a linear
blend of its neighbours, and levels past the last point hold the final values.
Adding a smoother ramp or a "breather" level is a data edit, not a code change.
"""
from __future__ import annotations

from bisect import bisect_right
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Difficulty:
    """The knobs one level runs with.

    * ``speed_scale`` multiplies every lane's speed.
    * ``road_gap_scale`` multiplies gaps between vehicles: below 1 = denser traffic.
    * ``river_gap_scale`` multiplies gaps between logs/turtles: above 1 = fewer
      platforms. The two gap scales pull in opposite directions because on the
      road the movers are the hazard and on the river they are the safety.
    * ``time_limit`` is the seconds the frog has per life.
    """

    speed_scale: float
    road_gap_scale: float
    river_gap_scale: float
    time_limit: float

    def __post_init__(self) -> None:
        for name in ("speed_scale", "road_gap_scale", "river_gap_scale", "time_limit"):
            if not getattr(self, name) > 0:
                raise ValueError(f"{name} must be > 0, got {getattr(self, name)!r}")


@dataclass(frozen=True, slots=True)
class DifficultyPoint:
    level: int
    difficulty: Difficulty


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


class DifficultyCurve:
    """Piecewise-linear interpolation over keyframes, clamped at both ends."""

    def __init__(self, points: list[DifficultyPoint]) -> None:
        if not points:
            raise ValueError("difficulty curve needs at least one point")
        levels = [p.level for p in points]
        if levels[0] < 1:
            raise ValueError("difficulty levels start at 1")
        if any(b <= a for a, b in zip(levels, levels[1:])):
            raise ValueError(f"difficulty levels must be strictly increasing, got {levels}")
        self._points = tuple(points)
        self._levels = levels

    @property
    def points(self) -> tuple[DifficultyPoint, ...]:
        return self._points

    def at(self, level: int) -> Difficulty:
        if level < 1:
            raise ValueError(f"level must be >= 1, got {level}")
        i = bisect_right(self._levels, level)
        if i == 0:
            return self._points[0].difficulty
        if i == len(self._points):
            return self._points[-1].difficulty
        lo, hi = self._points[i - 1], self._points[i]
        t = (level - lo.level) / (hi.level - lo.level)
        a, b = lo.difficulty, hi.difficulty
        return Difficulty(
            speed_scale=_lerp(a.speed_scale, b.speed_scale, t),
            road_gap_scale=_lerp(a.road_gap_scale, b.road_gap_scale, t),
            river_gap_scale=_lerp(a.river_gap_scale, b.river_gap_scale, t),
            time_limit=_lerp(a.time_limit, b.time_limit, t),
        )
