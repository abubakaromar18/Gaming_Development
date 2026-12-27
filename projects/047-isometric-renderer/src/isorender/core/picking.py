"""Mouse picking: which tile, face, or object is under a screen point?

With elevation, the naive inverse projection is wrong: a screen point maps
to a whole *ray* through tile space, and the tile under the cursor is the
first column that ray hits, which may be a tall cliff in front of the ground
the flat inverse lands on.

Two complementary pickers:

* ``pick_tile`` marches the ray front to back through the height grid, one
  cell at a time (a 2D DDA, as in Amanatides & Woo voxel traversal). It
  touches only the cells along the ray, independent of map size, and needs
  nothing from the renderer. Used for terrain editing.
* ``pick_drawn`` scans the painted items in reverse draw order and returns
  the first whose silhouette contains the point: the item whose pixels are
  actually on top. O(n) per query, but it handles every item kind and is
  correct by construction whenever the draw order is. Used for selection.

Tests check the two agree on terrain.
"""
from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import TypeVar

from .depth import DrawItem
from .projection import Face, Projection

T = TypeVar("T")


@dataclass(frozen=True, slots=True)
class TileHit:
    cell: tuple[int, int]   # view-space cell
    face: Face
    level: int


def pick_tile(
    projection: Projection,
    sx: float,
    sy: float,
    width: int,
    height: int,
    level_at: Callable[[int, int], int],
    max_level: int,
) -> TileHit | None:
    """First terrain column hit by the view ray through screen point (sx, sy).

    ``sx, sy`` are relative to the projected tile-space origin. ``level_at``
    gives the column top of view cell (i, j) for 0 <= i < width, 0 <= j < height.

    The ray: (x, y, z) = start + s * (1, 1, k) keeps the screen point fixed,
    where k = ``projection.ray_climb``. We start where it crosses z = max_level
    (nothing can be hit above that) and walk s downward, i.e. away from the
    camera, until it reaches z = 0 or leaves the map on the far side.
    """
    if width <= 0 or height <= 0:
        return None
    k = projection.ray_climb
    z_top = float(max_level)
    x, y = projection.unproject(sx, sy, z_top)

    # Moving toward -x/-y, a point on a boundary belongs to the cell below it.
    i = math.ceil(x) - 1
    j = math.ceil(y) - 1
    next_x = x - i          # distance (in s) to the next x boundary
    next_y = y - j
    travelled = 0.0
    entered = Face.TOP
    max_travel = z_top / k  # where the ray reaches z = 0

    while i >= 0 and j >= 0:
        exit_at = min(next_x, next_y, max_travel)
        if i < width and j < height:
            top = level_at(i, j)
            z_exit = z_top - exit_at * k
            if z_exit <= top + 1e-12:
                z_enter = z_top - travelled * k
                face = Face.TOP if z_enter > top else entered
                return TileHit((i, j), face, top)
        if exit_at >= max_travel:
            return None
        travelled = exit_at
        if next_x <= next_y:   # ties step diagonally; the ray grazes a corner
            if next_y == next_x:
                j -= 1
                next_y += 1
            i -= 1
            next_x += 1
            entered = Face.RIGHT   # came in through the cell's +x side
        else:
            j -= 1
            next_y += 1
            entered = Face.LEFT    # came in through the cell's +y side
    return None


def pick_drawn(
    order: Sequence[DrawItem[T]], projection: Projection, sx: float, sy: float
) -> tuple[DrawItem[T], Face] | None:
    """Topmost painted item at the screen point, and which face of it."""
    p, q, r = projection.slab_coords(sx, sy)
    for item in reversed(order):
        hexagon = item.hexagon if item.hexagon is not None else projection.hexagon(item.box)
        if hexagon.contains(p, q, r):
            return item, projection.face_at(item.box, sx, sy)
    return None
