import math
import random

import pytest

from helpers import PROJ
from isorender.core import Box3, DrawItem, Face, pick_drawn, pick_tile, sort_topological


def heightmap(rng, w, h, top):
    return [[rng.randint(0, top) for _ in range(h)] for _ in range(w)]


def oracle(levels, w, h, sx, sy):
    """Brute force: paint every column in a correct order, take the topmost."""
    cols = [DrawItem(Box3.cell_column(i, j, levels[i][j]), (i, j)) for i in range(w) for j in range(h)]
    order, _ = sort_topological(cols, PROJ)
    hit = pick_drawn(order, PROJ, sx, sy)
    return None if hit is None else (hit[0].payload, hit[1])


@pytest.mark.parametrize("seed", range(8))
def test_ray_march_agrees_with_brute_force(seed):
    rng = random.Random(seed)
    w, h, top = rng.randint(3, 9), rng.randint(3, 9), rng.randint(1, 6)
    levels = heightmap(rng, w, h, top)
    max_level = max(max(col) for col in levels)
    for _ in range(400):
        sx = rng.uniform(-h * 32 - 40, w * 32 + 40)
        sy = rng.uniform(-max_level * 16 - 40, (w + h) * 16 + 40)
        hit = pick_tile(PROJ, sx, sy, w, h, lambda i, j: levels[i][j], max_level)
        got = None if hit is None else (hit.cell, hit.face)
        assert got == oracle(levels, w, h, sx, sy), (sx, sy)


def test_flat_map_matches_the_simple_inverse():
    rng = random.Random(3)
    for _ in range(200):
        x, y = rng.uniform(0.01, 7.99), rng.uniform(0.01, 7.99)
        sx, sy = PROJ.project(x, y, 2)
        hit = pick_tile(PROJ, sx, sy, 8, 8, lambda i, j: 2, 2)
        assert hit.cell == (math.floor(x), math.floor(y)) and hit.face is Face.TOP


def test_a_cliff_hides_the_ground_behind_it():
    levels = {(i, j): 0 for i in range(6) for j in range(6)}
    levels[(3, 3)] = 5
    # Aim at the ground cell (2, 2), which sits right behind the tall column.
    sx, sy = PROJ.project(2.5, 2.5, 0)
    naive = PROJ.unproject(sx, sy, 0)
    assert (math.floor(naive[0]), math.floor(naive[1])) == (2, 2)
    hit = pick_tile(PROJ, sx, sy, 6, 6, lambda i, j: levels[(i, j)], 5)
    assert hit.cell == (3, 3) and hit.face in (Face.LEFT, Face.RIGHT)


def test_side_faces_are_reported():
    levels = lambda i, j: 4 if (i, j) == (1, 1) else 0
    right = PROJ.project(2, 1.5, 2)      # middle of the +x face
    left = PROJ.project(1.5, 2, 2)       # middle of the +y face
    assert pick_tile(PROJ, *right, 3, 3, levels, 4).face is Face.RIGHT
    assert pick_tile(PROJ, *left, 3, 3, levels, 4).face is Face.LEFT


def test_misses_outside_the_map():
    flat = lambda i, j: 1
    assert pick_tile(PROJ, *PROJ.project(-2, -2, 1), 4, 4, flat, 1) is None
    assert pick_tile(PROJ, *PROJ.project(9, 9, 1), 4, 4, flat, 1) is None
    assert pick_tile(PROJ, 0, 0, 0, 4, flat, 1) is None


def test_pick_drawn_returns_the_object_in_front():
    ground = DrawItem(Box3.cell_column(0, 0, 1), "ground")
    unit = DrawItem(Box3(0.3, 0.3, 1, 0.7, 0.7, 3), "unit")
    order, _ = sort_topological([unit, ground], PROJ)
    item, face = pick_drawn(order, PROJ, *PROJ.project(0.5, 0.5, 3))
    assert item.payload == "unit" and face is Face.TOP
    item, _ = pick_drawn(order, PROJ, *PROJ.project(0.05, 0.95, 1))
    assert item.payload == "ground"
    assert pick_drawn(order, PROJ, 500, 500) is None
