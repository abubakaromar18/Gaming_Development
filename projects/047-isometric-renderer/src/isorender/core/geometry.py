"""Axis-aligned 3D boxes in tile space.

Units: one tile is 1 x 1 on the ground plane, and z is measured in height
*levels* (one terrain step). Everything the renderer draws, terrain columns,
buildings, trees and units, is described by one of these boxes. That single
shape is what makes depth sorting and picking uniform across item kinds.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Box3:
    x0: float
    y0: float
    z0: float
    x1: float
    y1: float
    z1: float

    def __post_init__(self) -> None:
        if self.x1 < self.x0 or self.y1 < self.y0 or self.z1 < self.z0:
            raise ValueError(f"Box3 max corner must not be below min corner: {self}")

    @classmethod
    def cell_column(cls, i: int, j: int, top: float, bottom: float = 0.0) -> Box3:
        """The solid column under ground cell (i, j)."""
        return cls(i, j, bottom, i + 1, j + 1, top)

    @property
    def center(self) -> tuple[float, float, float]:
        return ((self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2, (self.z0 + self.z1) / 2)

    def intersects(self, other: Box3) -> bool:
        """True if the boxes share interior volume (touching faces do not count)."""
        return (
            self.x0 < other.x1 and other.x0 < self.x1
            and self.y0 < other.y1 and other.y0 < self.y1
            and self.z0 < other.z1 and other.z0 < self.z1
        )
