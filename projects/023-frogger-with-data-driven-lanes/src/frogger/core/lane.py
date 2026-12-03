"""A lane is a spawner: it turns one ``LaneSpec`` into a stream of movers.

Spacing is measured in *cells*, not seconds. Each new mover is placed exactly
``gap`` cells behind the previous one, where ``gap`` is rolled from the lane's
``[min_gap, max_gap]`` range (scaled by the difficulty curve). Because the
spawn position is computed rather than "wherever the timer fired", traffic is
identical at 30 or 240 FPS, and the guarantee "there is always at least a
frog-sized hole" holds for any ``dt``.

Positions use a *travel coordinate* ``s``: the distance a mover's trailing
edge has travelled past the spawn edge. Right-moving and left-moving lanes are
mirror images in ``s``, so the spawning code is written once.
"""
from __future__ import annotations

import random
from dataclasses import dataclass

from .difficulty import Difficulty
from .level_data import LaneKind, LaneSpec


@dataclass(slots=True)
class Mover:
    """A car, truck, log, or turtle group. ``x`` is the left edge in cells."""

    x: float
    length: float
    phase: float = 0.0  # offset into the dive cycle (seconds); 0 for non-divers

    @property
    def right(self) -> float:
        return self.x + self.length

    def overlaps(self, lo: float, hi: float) -> bool:
        return self.x < hi and lo < self.right

    def contains(self, x: float) -> bool:
        return self.x <= x <= self.right


class Lane:
    def __init__(self, spec: LaneSpec, width: int, difficulty: Difficulty, rng: random.Random) -> None:
        self.spec = spec
        self.width = width
        self.rng = rng
        self.clock = 0.0
        self.movers: list[Mover] = []  # oldest (furthest along) first
        if spec.kind.has_movers:
            scale = difficulty.road_gap_scale if spec.kind is LaneKind.ROAD else difficulty.river_gap_scale
            self.velocity = spec.direction * spec.speed * difficulty.speed_scale
            self.min_gap = spec.min_gap * scale
            self.max_gap = spec.max_gap * scale
            self._next_gap = self._roll_gap()
            self._prewarm()
        else:
            self.velocity = 0.0
            self.min_gap = self.max_gap = 0.0
            self._next_gap = 0.0

    @property
    def kind(self) -> LaneKind:
        return self.spec.kind

    # -- travel-coordinate helpers -------------------------------------------------

    def _s(self, m: Mover) -> float:
        return m.x if self.spec.direction > 0 else self.width - m.right

    def _x_for(self, s: float, length: float) -> float:
        return s if self.spec.direction > 0 else self.width - s - length

    def _roll_gap(self) -> float:
        return self.rng.uniform(self.min_gap, self.max_gap)

    # -- spawning ------------------------------------------------------------------

    def spawn_at(self, x: float) -> Mover:
        """Append a mover at ``x`` (left edge) as the newest in the lane."""
        dive = self.spec.dive
        phase = self.rng.uniform(0.0, dive.period) if dive else 0.0
        mover = Mover(x, self.spec.length, phase)
        self.movers.append(mover)
        return mover

    def _fill(self) -> None:
        """Spawn behind the newest mover while there is room for another gap.

        A new mover is born at the spawn edge (its leading edge at most one
        frame's travel into view), so movers slide in rather than pop in.
        """
        length = self.spec.length
        if not self.movers:
            self.spawn_at(self._x_for(-length, length))
            self._next_gap = self._roll_gap()
        while (newest := self._s(self.movers[-1])) >= self._next_gap:
            self.spawn_at(self._x_for(newest - self._next_gap - length, length))
            self._next_gap = self._roll_gap()

    def _despawn(self) -> None:
        while self.movers and self._s(self.movers[0]) >= self.width:
            self.movers.pop(0)

    def _prewarm(self) -> None:
        """Populate the lane as if it had been running forever.

        Start one mover just past the far edge at a random offset and let
        ``_fill`` chain the rest back to the spawn edge. No simulated time is
        needed, so pre-warming is exact and cheap.
        """
        length = self.spec.length
        self.spawn_at(self._x_for(self.width + self.rng.uniform(-length, self.max_gap), length))
        self._fill()
        self._despawn()

    # -- simulation ----------------------------------------------------------------

    def update(self, dt: float) -> None:
        if dt < 0:
            raise ValueError(f"dt must be >= 0, got {dt}")
        self.clock += dt
        if not self.kind.has_movers:
            return
        step = self.velocity * dt
        for m in self.movers:
            m.x += step
        self._despawn()
        self._fill()

    # -- queries used by the game rules -------------------------------------------

    def _cycle(self, m: Mover) -> float:
        dive = self.spec.dive
        assert dive is not None
        return (self.clock + m.phase) % dive.period

    def is_submerged(self, m: Mover) -> bool:
        dive = self.spec.dive
        return dive is not None and self._cycle(m) >= dive.period * dive.surfaced_fraction

    def is_about_to_dive(self, m: Mover) -> bool:
        dive = self.spec.dive
        if dive is None or self.is_submerged(m):
            return False
        return self._cycle(m) >= dive.period * dive.surfaced_fraction - dive.warning

    def hits(self, lo: float, hi: float) -> bool:
        """Does any mover overlap the span ``[lo, hi]``? (road collision)"""
        return any(m.overlaps(lo, hi) for m in self.movers)

    def platform_under(self, x: float) -> Mover | None:
        """The surfaced mover under point ``x``, if any. (river support)"""
        for m in self.movers:
            if m.contains(x) and not self.is_submerged(m):
                return m
        return None
