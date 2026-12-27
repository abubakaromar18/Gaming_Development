import random

import pytest

from helpers import PROJ, flat_world
from isorender.core import (
    Building, ItemKind, Orientation, SortMode, World, WorldConfig, build_scene, collect_items, pick_drawn, pick_terrain,
)


@pytest.fixture
def world():
    return World.generate(WorldConfig(width=20, height=16), random.Random(5))


def test_scene_contains_every_item_once(world):
    scene = build_scene(world, Orientation(0, 20, 16), PROJ)
    kinds = [it.payload.kind for it in scene.order]
    assert kinds.count(ItemKind.TERRAIN) == 20 * 16
    assert kinds.count(ItemKind.BUILDING) == len(world.buildings)
    assert kinds.count(ItemKind.TREE) == len(world.trees)
    assert kinds.count(ItemKind.UNIT) == len(world.units)
    assert scene.stats.cycles_broken == 0


@pytest.mark.parametrize("turns", range(4))
def test_rotation_keeps_the_same_items_in_view_bounds(world, turns):
    o = Orientation(turns, 20, 16)
    items = collect_items(world, o, PROJ)
    vw, vh = o.view_size
    assert len(items) == len(collect_items(world, Orientation(0, 20, 16), PROJ))
    for it in items:
        assert -1e-9 <= it.box.x0 and it.box.x1 <= vw + 1e-9 and -1e-9 <= it.box.y0 and it.box.y1 <= vh + 1e-9


def test_culling_drops_offscreen_items_only(world):
    o = Orientation(0, 20, 16)
    view = (-200.0, 0.0, 200.0, 300.0)
    culled = collect_items(world, o, PROJ, view)
    full = collect_items(world, o, PROJ)
    assert 0 < len(culled) < len(full)
    for it in full:
        left, top, right, bottom = PROJ.screen_rect(it.box)
        on_screen = right >= view[0] and left <= view[2] and bottom >= view[1] and top <= view[3]
        assert (it.payload in {c.payload for c in culled}) == on_screen


def test_naive_mode_has_no_stats(world):
    scene = build_scene(world, Orientation(0, 20, 16), PROJ, mode=SortMode.NAIVE)
    assert scene.stats is None and len(scene.order) == len(collect_items(world, Orientation(0, 20, 16), PROJ))


@pytest.mark.parametrize("turns", range(4))
def test_pick_terrain_reports_map_cells_under_any_rotation(turns):
    w = flat_world(width=6, height=4, level=2)
    o = Orientation(turns, 6, 4)
    for mx in range(6):
        for my in range(4):
            vx, vy = o.to_view(mx + 0.5, my + 0.5)
            hit = pick_terrain(w, o, PROJ, *PROJ.project(vx, vy, 2))
            assert hit.map_cell == (mx, my) and hit.level == 2


def test_building_hides_terrain_behind_it_in_scene_picks():
    w = flat_world(width=8, height=8, level=2)
    w.add_building(Building(2, 2, 6, 1, 4, 2, 0.3))     # a long wall
    o = Orientation(0, 8, 8)
    scene = build_scene(w, o, PROJ)
    sx, sy = PROJ.project(6.5, 2.5, 4)                 # top of the wall, far end
    item, _ = pick_drawn(scene.order, PROJ, sx, sy)
    assert item.payload.kind is ItemKind.BUILDING
    # The terrain-only ray march sees straight through the wall to the ground.
    assert pick_terrain(w, o, PROJ, sx, sy).level == 2
