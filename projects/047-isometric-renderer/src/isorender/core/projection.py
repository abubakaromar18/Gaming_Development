"""Dimetric ("2:1 isometric") projection between tile space and screen space.

    sx = (x - y) * tile_width / 2
    sy = (x + y) * tile_height / 2 - z * level_height

The viewer looks from the +x/+y/+z corner, so larger x, larger y and larger z
are all *closer* to the camera. Screen coordinates are relative to the
projection of the tile-space origin; the camera adds an on-screen offset.

A box projects to a centrally symmetric hexagon whose edges are parallel to
the projections of the three world axes. Such a hexagon is exactly the
intersection of three slabs, one per axis normal. In screen terms those three
quantities are:

    p = 2 * sx / tile_width               = x - y
    q = sy + sx * tile_height / tile_width = x * th - z * lh
    r = sy - sx * tile_height / tile_width = y * th - z * lh

so a box's silhouette is three intervals (cheap overlap tests, exact
point-in-silhouette tests) instead of a polygon.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from enum import Enum

from .geometry import Box3

Point = tuple[float, float]
Interval = tuple[float, float]


class Face(Enum):
    """The three faces of a box visible from the camera corner."""

    TOP = "top"
    LEFT = "left"    # the +y side, lower-left on screen
    RIGHT = "right"  # the +x side, lower-right on screen


@dataclass(frozen=True, slots=True)
class Hexagon:
    """A box silhouette as three slab intervals (see module docstring)."""

    p: Interval
    q: Interval
    r: Interval

    def overlaps(self, other: Hexagon, eps: float = 1e-9) -> bool:
        """Interiors overlap. Shared edges do not count, so boxes that merely
        touch on screen create no ordering constraint."""
        return (
            self.p[0] < other.p[1] - eps and other.p[0] < self.p[1] - eps
            and self.q[0] < other.q[1] - eps and other.q[0] < self.q[1] - eps
            and self.r[0] < other.r[1] - eps and other.r[0] < self.r[1] - eps
        )

    def contains(self, p: float, q: float, r: float) -> bool:
        return (
            self.p[0] <= p <= self.p[1]
            and self.q[0] <= q <= self.q[1]
            and self.r[0] <= r <= self.r[1]
        )


@dataclass(frozen=True, slots=True)
class Projection:
    tile_width: float = 64.0
    tile_height: float = 32.0
    level_height: float = 16.0

    def __post_init__(self) -> None:
        for name in ("tile_width", "tile_height", "level_height"):
            value = getattr(self, name)
            if not (math.isfinite(value) and value > 0):
                raise ValueError(f"{name} must be a positive number, got {value!r}")

    def scaled(self, zoom: float) -> Projection:
        if not (math.isfinite(zoom) and zoom > 0):
            raise ValueError(f"zoom must be positive, got {zoom!r}")
        return Projection(self.tile_width * zoom, self.tile_height * zoom, self.level_height * zoom)

    # -- points ---------------------------------------------------------------

    def project(self, x: float, y: float, z: float = 0.0) -> Point:
        return (
            (x - y) * self.tile_width / 2,
            (x + y) * self.tile_height / 2 - z * self.level_height,
        )

    def unproject(self, sx: float, sy: float, z: float = 0.0) -> Point:
        """Inverse of ``project`` on the horizontal plane at height ``z``."""
        u = 2 * sx / self.tile_width                            # x - y
        v = 2 * (sy + z * self.level_height) / self.tile_height  # x + y
        return ((v + u) / 2, (v - u) / 2)

    def slab_coords(self, sx: float, sy: float) -> tuple[float, float, float]:
        """(p, q, r) of a screen point, for ``Hexagon.contains``."""
        k = self.tile_height / self.tile_width
        return (2 * sx / self.tile_width, sy + sx * k, sy - sx * k)

    @property
    def ray_climb(self) -> float:
        """dz per unit step of (x, y) along the view ray. Moving (+1, +1) in x/y
        and ``ray_climb`` in z leaves the screen position unchanged."""
        return self.tile_height / self.level_height

    # -- boxes ----------------------------------------------------------------

    def hexagon(self, b: Box3) -> Hexagon:
        th, lh = self.tile_height, self.level_height
        return Hexagon(
            p=(b.x0 - b.y1, b.x1 - b.y0),
            q=(b.x0 * th - b.z1 * lh, b.x1 * th - b.z0 * lh),
            r=(b.y0 * th - b.z1 * lh, b.y1 * th - b.z0 * lh),
        )

    def screen_rect(self, b: Box3) -> tuple[float, float, float, float]:
        """Screen-space bounding rectangle (left, top, right, bottom)."""
        h = self.hexagon(b)
        half_w = self.tile_width / 2
        return (h.p[0] * half_w, (h.q[0] + h.r[0]) / 2, h.p[1] * half_w, (h.q[1] + h.r[1]) / 2)

    def faces(self, b: Box3) -> dict[Face, list[Point]]:
        """Screen polygons of the three visible faces, ready to fill."""
        P = self.project
        return {
            Face.TOP: [P(b.x0, b.y0, b.z1), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)],
            Face.LEFT: [P(b.x0, b.y1, b.z1), P(b.x1, b.y1, b.z1), P(b.x1, b.y1, b.z0), P(b.x0, b.y1, b.z0)],
            Face.RIGHT: [P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x1, b.y1, b.z0), P(b.x1, b.y0, b.z0)],
        }

    def face_at(self, b: Box3, sx: float, sy: float) -> Face:
        """Which visible face of ``b`` a screen point inside its silhouette is on."""
        x, y = self.unproject(sx, sy, b.z1)
        if b.x0 <= x <= b.x1 and b.y0 <= y <= b.y1:
            return Face.TOP
        # Below the top face, the silhouette splits at the vertical edge
        # through the front corner (x1, y1).
        front_sx, _ = self.project(b.x1, b.y1)
        return Face.RIGHT if sx > front_sx else Face.LEFT
