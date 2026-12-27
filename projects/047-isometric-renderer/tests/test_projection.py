import math
import random

import pytest

from helpers import PROJ
from isorender.core import Box3, Face, Projection


def point_in_polygon(pt, poly):
    x, y = pt
    inside = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def test_project_origin_and_axes():
    assert PROJ.project(0, 0, 0) == (0, 0)
    assert PROJ.project(1, 0, 0) == (32, 16)     # +x goes down-right
    assert PROJ.project(0, 1, 0) == (-32, 16)    # +y goes down-left
    assert PROJ.project(0, 0, 1) == (0, -16)     # +z goes straight up


@pytest.mark.parametrize("z", [0.0, 2.5, -1.0])
def test_unproject_inverts_project_on_any_plane(z):
    rng = random.Random(1)
    for _ in range(200):
        x, y = rng.uniform(-20, 20), rng.uniform(-20, 20)
        ux, uy = PROJ.unproject(*PROJ.project(x, y, z), z)
        assert math.isclose(ux, x, abs_tol=1e-9) and math.isclose(uy, y, abs_tol=1e-9)


def test_ray_climb_keeps_screen_point_fixed():
    k = PROJ.ray_climb
    a = PROJ.project(1.3, 2.7, 0.4)
    b = PROJ.project(1.3 + 2, 2.7 + 2, 0.4 + 2 * k)
    assert a == pytest.approx(b)


def test_hexagon_contains_exactly_the_union_of_visible_faces():
    rng = random.Random(4)
    for _ in range(30):
        x, y, z = rng.uniform(-3, 3), rng.uniform(-3, 3), rng.uniform(0, 2)
        box = Box3(x, y, z, x + rng.uniform(0.2, 5), y + rng.uniform(0.2, 5), z + rng.uniform(0.2, 4))
        hexagon = PROJ.hexagon(box)
        faces = PROJ.faces(box)
        left, top, right, bottom = PROJ.screen_rect(box)
        for _ in range(200):
            pt = (rng.uniform(left - 20, right + 20), rng.uniform(top - 20, bottom + 20))
            in_faces = any(point_in_polygon(pt, poly) for poly in faces.values())
            assert hexagon.contains(*PROJ.slab_coords(*pt)) == in_faces


def test_screen_rect_bounds_all_corners():
    box = Box3(1, 2, 0.5, 4, 3, 2.5)
    xs, ys = [], []
    for cx in (box.x0, box.x1):
        for cy in (box.y0, box.y1):
            for cz in (box.z0, box.z1):
                sx, sy = PROJ.project(cx, cy, cz)
                xs.append(sx)
                ys.append(sy)
    assert PROJ.screen_rect(box) == pytest.approx((min(xs), min(ys), max(xs), max(ys)))


def test_touching_silhouettes_do_not_overlap():
    a = PROJ.hexagon(Box3.cell_column(0, 0, 1))
    b = PROJ.hexagon(Box3.cell_column(1, -1, 1))   # same diagonal: shares one vertical edge
    assert not a.overlaps(b)
    c = PROJ.hexagon(Box3.cell_column(1, 0, 1))    # in front: overlaps
    assert a.overlaps(c)


def test_face_at_identifies_each_face():
    box = Box3(0, 0, 0, 1, 1, 2)
    for face, poly in PROJ.faces(box).items():
        cx = sum(p[0] for p in poly) / 4
        cy = sum(p[1] for p in poly) / 4
        assert PROJ.face_at(box, cx, cy) is face


def test_scaled_projection_scales_screen_positions():
    assert PROJ.scaled(2).project(1, 0, 1) == (64, 0)
    with pytest.raises(ValueError):
        PROJ.scaled(0)


@pytest.mark.parametrize("kwargs", [{"tile_width": 0}, {"tile_height": -1}, {"level_height": float("nan")}])
def test_projection_rejects_bad_sizes(kwargs):
    with pytest.raises(ValueError):
        Projection(**kwargs)


def test_box_validation_and_intersection():
    with pytest.raises(ValueError):
        Box3(1, 0, 0, 0, 1, 1)
    a = Box3(0, 0, 0, 1, 1, 1)
    assert a.intersects(Box3(0.5, 0.5, 0.5, 2, 2, 2))
    assert not a.intersects(Box3(1, 0, 0, 2, 1, 1))   # touching faces only
    assert Face.TOP.value == "top"
