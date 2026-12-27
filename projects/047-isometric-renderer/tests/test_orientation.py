import random

import pytest

from isorender.core import Box3, Orientation


@pytest.mark.parametrize("turns", range(4))
def test_round_trip(turns):
    o = Orientation(turns, 7, 4)
    rng = random.Random(turns)
    for _ in range(100):
        x, y = rng.uniform(0, 7), rng.uniform(0, 4)
        assert o.to_map(*o.to_view(x, y)) == pytest.approx((x, y))


@pytest.mark.parametrize("turns", range(4))
def test_cells_map_one_to_one(turns):
    o = Orientation(turns, 5, 3)
    vw, vh = o.view_size
    cells = {o.cell_to_map(i, j) for i in range(vw) for j in range(vh)}
    assert cells == {(x, y) for x in range(5) for y in range(3)}


def test_view_size_swaps_on_odd_turns():
    assert Orientation(0, 5, 3).view_size == (5, 3)
    assert Orientation(1, 5, 3).view_size == (3, 5)
    assert Orientation(2, 5, 3).view_size == (5, 3)


def test_four_quarter_turns_is_identity_and_each_turn_rotates_90():
    o = Orientation(0, 6, 6)
    assert o.rotated(4) == o
    assert o.rotated(-1).turns == 3
    # The map corner nearest the camera (max view x + y) changes every turn.
    nearest = []
    for t in range(4):
        r = o.rotated(t)
        corners = [(0, 0), (6, 0), (0, 6), (6, 6)]
        nearest.append(max(corners, key=lambda c: sum(r.to_view(*c))))
    assert len(set(nearest)) == 4


def test_box_to_view_preserves_size_and_height():
    o = Orientation(1, 10, 8)
    box = o.box_to_view(Box3(2, 1, 0.5, 5, 2, 3))
    assert (box.x1 - box.x0, box.y1 - box.y0) == pytest.approx((1, 3))
    assert (box.z0, box.z1) == (0.5, 3)


def test_rejects_bad_arguments():
    with pytest.raises(ValueError):
        Orientation(4, 3, 3)
    with pytest.raises(ValueError):
        Orientation(0, 0, 3)
