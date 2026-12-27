"""Quarter-turn view rotation.

Isometric games (SimCity 2000, RollerCoaster Tycoon, Age of Empires II's
editor) let you rotate the map in 90 degree steps so tall things stop hiding
what's behind them. Rather than teach the projection about rotation, we
rotate *coordinates*: the world stays in map space, and each frame the scene
is built in view space, where the camera always looks from the +x/+y corner.
Sorting, picking and drawing then never need to know the rotation exists.
"""
from __future__ import annotations

from dataclasses import dataclass

from .geometry import Box3


@dataclass(frozen=True, slots=True)
class Orientation:
    """Maps continuous map coordinates to view coordinates for a W x H map."""

    turns: int
    map_width: int
    map_height: int

    def __post_init__(self) -> None:
        if self.turns not in (0, 1, 2, 3):
            raise ValueError(f"turns must be 0..3, got {self.turns!r}")
        if self.map_width <= 0 or self.map_height <= 0:
            raise ValueError("map dimensions must be positive")

    def rotated(self, step: int) -> Orientation:
        return Orientation((self.turns + step) % 4, self.map_width, self.map_height)

    @property
    def view_size(self) -> tuple[int, int]:
        if self.turns % 2:
            return (self.map_height, self.map_width)
        return (self.map_width, self.map_height)

    def to_view(self, x: float, y: float) -> tuple[float, float]:
        w, h = self.map_width, self.map_height
        if self.turns == 0:
            return (x, y)
        if self.turns == 1:
            return (h - y, x)
        if self.turns == 2:
            return (w - x, h - y)
        return (y, w - x)

    def to_map(self, vx: float, vy: float) -> tuple[float, float]:
        w, h = self.map_width, self.map_height
        if self.turns == 0:
            return (vx, vy)
        if self.turns == 1:
            return (vy, h - vx)
        if self.turns == 2:
            return (w - vx, h - vy)
        return (w - vy, vx)

    def cell_to_map(self, vi: int, vj: int) -> tuple[int, int]:
        """The map cell shown at view cell (vi, vj). Cells are mapped through
        their centers so the integer rounding is unambiguous."""
        mx, my = self.to_map(vi + 0.5, vj + 0.5)
        return (int(mx // 1), int(my // 1))

    def box_to_view(self, b: Box3) -> Box3:
        ax, ay = self.to_view(b.x0, b.y0)
        bx, by = self.to_view(b.x1, b.y1)
        return Box3(min(ax, bx), min(ay, by), b.z0, max(ax, bx), max(ay, by), b.z1)
