"""Shared test oracles and builders."""
from __future__ import annotations

import random

from isorender.core import Box3, DrawItem, Projection, TileMap, World, WorldConfig

PROJ = Projection(64, 32, 16)


def ray_front(projection: Projection, boxes: list[Box3], sx: float, sy: float) -> int | None:
    """Ground truth by ray casting: index of the box whose surface the camera
    actually sees at screen point (sx, sy), independent of any draw order.

    The view ray is (x0 + s, y0 + s, k * s); the camera sits at s = +inf, so
    the visible box is the one whose intersection interval ends latest.
    """
    k = projection.ray_climb
    x0, y0 = projection.unproject(sx, sy, 0.0)
    best, best_s = None, float("-inf")
    for idx, b in enumerate(boxes):
        lo = max(b.x0 - x0, b.y0 - y0, b.z0 / k)
        hi = min(b.x1 - x0, b.y1 - y0, b.z1 / k)
        if lo < hi and hi > best_s:
            best, best_s = idx, hi
    return best


def painter_front(projection: Projection, order: list[DrawItem[int]], sx: float, sy: float) -> int | None:
    """What a painter's algorithm shows: the last drawn box covering the point."""
    p, q, r = projection.slab_coords(sx, sy)
    for item in reversed(order):
        if projection.hexagon(item.box).contains(p, q, r):
            return item.payload
    return None


def random_boxes(rng: random.Random, count: int, extent: float = 8.0) -> list[Box3]:
    """Non-intersecting boxes of mixed shapes, including long walls and stacks."""
    boxes: list[Box3] = []
    tries = 0
    while len(boxes) < count and tries < count * 200:
        tries += 1
        w = rng.choice((0.3, 0.6, 1.0, 2.0, 4.0, 6.0))
        d = rng.choice((0.3, 0.6, 1.0, 2.0)) if w > 2 else rng.choice((0.3, 0.6, 1.0, 2.0, 4.0, 6.0))
        h = rng.uniform(0.3, 3.0)
        x, y, z = rng.uniform(0, extent - w), rng.uniform(0, extent - d), rng.choice((0.0, 0.0, rng.uniform(0, 3)))
        box = Box3(x, y, z, x + w, y + d, z + h)
        if not any(box.intersects(other) for other in boxes):
            boxes.append(box)
    return boxes


def sample_points(projection: Projection, boxes: list[Box3], rng: random.Random, n: int) -> list[tuple[float, float]]:
    rects = [projection.screen_rect(b) for b in boxes]
    left = min(r[0] for r in rects)
    top = min(r[1] for r in rects)
    right = max(r[2] for r in rects)
    bottom = max(r[3] for r in rects)
    return [(rng.uniform(left, right), rng.uniform(top, bottom)) for _ in range(n)]


def flat_world(width: int = 8, height: int = 8, level: int = 3, **changes: object) -> World:
    """A world with no props or units, for precise geometric tests."""
    config = WorldConfig(width=width, height=height, building_count=0, tree_density=0.0, unit_count=0, **changes)
    return World(config, TileMap(width, height, [level] * (width * height), config))
