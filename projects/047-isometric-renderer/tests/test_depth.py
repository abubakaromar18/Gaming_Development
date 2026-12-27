import random

import pytest

from helpers import PROJ, painter_front, random_boxes, ray_front, sample_points
from isorender.core import Box3, DrawItem, behind, sort_naive, sort_topological


def items(boxes):
    return [DrawItem(b, i) for i, b in enumerate(boxes)]


def mismatches(order, boxes, points):
    return sum(painter_front(PROJ, order, *pt) != ray_front(PROJ, boxes, *pt) for pt in points)


def test_behind_uses_the_camera_side_of_a_separating_plane():
    a = Box3(0, 0, 0, 1, 1, 1)
    assert behind(a, Box3(1, 0, 0, 2, 1, 1)) == -1     # b is further +x: in front
    assert behind(a, Box3(0, -1, 0, 1, 0, 1)) == 1     # b is further -y: behind
    assert behind(a, Box3(0, 0, 1, 1, 1, 2)) == -1     # b sits on top
    assert behind(a, Box3(0.5, 0.5, 0.5, 2, 2, 2)) == 0


# A 6x1 wall and a unit tucked behind its far end. Their centers say the unit
# is nearer the camera (larger x + y), but the wall's +y face covers it.
WALL = Box3(0, 0, 0, 6, 1, 2)
UNIT_BEHIND = Box3(5.0, -0.6, 0, 5.4, -0.2, 1.5)


def test_naive_key_gets_a_long_wall_wrong():
    boxes = [WALL, UNIT_BEHIND]
    order = sort_naive(items(boxes))
    assert [it.payload for it in order] == [0, 1]       # unit painted over the wall: wrong
    points = sample_points(PROJ, boxes, random.Random(1), 3000)
    assert mismatches(order, boxes, points) > 0


def test_topological_sort_gets_the_long_wall_right():
    boxes = [WALL, UNIT_BEHIND]
    order, stats = sort_topological(items(boxes), PROJ)
    assert [it.payload for it in order] == [1, 0]
    assert stats.edges == 1 and stats.cycles_broken == 0
    points = sample_points(PROJ, boxes, random.Random(1), 3000)
    assert mismatches(order, boxes, points) == 0


def test_stacked_boxes_draw_bottom_first():
    boxes = [Box3(0, 0, 2, 1, 1, 3), Box3(0, 0, 0, 1, 1, 2)]
    order, _ = sort_topological(items(boxes), PROJ)
    assert [it.payload for it in order] == [1, 0]


@pytest.mark.parametrize("seed", range(12))
def test_painter_order_matches_ray_casting_for_random_scenes(seed):
    """The strongest check: at thousands of random pixels, the box a painter
    would show is the box a ray actually hits first."""
    rng = random.Random(seed)
    boxes = random_boxes(rng, 40)
    order, stats = sort_topological(items(boxes), PROJ)
    assert stats.cycles_broken == 0 and stats.intersecting == 0
    assert sorted(it.payload for it in order) == list(range(len(boxes)))
    assert mismatches(order, boxes, sample_points(PROJ, boxes, rng, 2500)) == 0


def test_naive_sort_fails_some_random_scenes():
    failures = 0
    for seed in range(12):
        rng = random.Random(seed)
        boxes = random_boxes(rng, 40)
        failures += mismatches(sort_naive(items(boxes)), boxes, sample_points(PROJ, boxes, rng, 2500)) > 0
    assert failures >= 6


def test_every_overlapping_pair_is_ordered_by_its_separating_plane():
    rng = random.Random(77)
    boxes = random_boxes(rng, 60)
    order, _ = sort_topological(items(boxes), PROJ)
    position = {it.payload: n for n, it in enumerate(order)}
    for i, a in enumerate(boxes):
        for j, b in enumerate(boxes):
            if i < j and PROJ.hexagon(a).overlaps(PROJ.hexagon(b)):
                assert (position[i] < position[j]) == (behind(a, b) < 0)


def test_bucket_size_changes_work_done_not_the_answer():
    rng = random.Random(5)
    boxes = random_boxes(rng, 50)
    small, s_stats = sort_topological(items(boxes), PROJ, bucket=16)
    huge, h_stats = sort_topological(items(boxes), PROJ, bucket=1e6)
    assert s_stats.pairs_tested < h_stats.pairs_tested <= len(boxes) * (len(boxes) - 1) // 2
    assert s_stats.edges == h_stats.edges
    points = sample_points(PROJ, boxes, rng, 1500)
    assert mismatches(small, boxes, points) == mismatches(huge, boxes, points) == 0
    with pytest.raises(ValueError):
        sort_topological(items(boxes), PROJ, bucket=0)


def test_spatial_hash_prunes_pairs_on_a_large_grid():
    boxes = [Box3.cell_column(x, y, (x * 7 + y * 3) % 4) for y in range(30) for x in range(30)]
    _, stats = sort_topological(items(boxes), PROJ)
    all_pairs = len(boxes) * (len(boxes) - 1) // 2
    assert stats.pairs_tested < all_pairs / 15


def test_interpenetrating_cycle_is_broken_deterministically():
    # Three mutually interpenetrating boxes plus one clean box.
    boxes = [Box3(0, 0, 0, 2, 2, 2), Box3(1, 1, 1, 3, 3, 3), Box3(0.5, 1.5, 0.5, 2.5, 2.5, 1.5), Box3(5, 5, 0, 6, 6, 1)]
    first, stats = sort_topological(items(boxes), PROJ)
    again, _ = sort_topological(items(boxes), PROJ)
    assert [i.payload for i in first] == [i.payload for i in again]
    assert stats.intersecting >= 2
    assert sorted(i.payload for i in first) == [0, 1, 2, 3]


def test_empty_and_single_inputs():
    assert sort_topological([], PROJ)[0] == []
    order, stats = sort_topological(items([WALL]), PROJ)
    assert [i.payload for i in order] == [0] and stats.edges == 0
