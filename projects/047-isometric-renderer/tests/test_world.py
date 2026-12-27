import math
import random

import pytest

from helpers import flat_world
from isorender.core import Building, EditResult, Kind, Unit, World, WorldConfig


@pytest.fixture
def world():
    return World.generate(WorldConfig(), random.Random(7))


def snapshot(w):
    return (w.tiles.levels(), w.buildings, sorted(w.trees), [(u.x, u.y, u.target) for u in w.units])


def test_generation_is_reproducible_from_a_seed():
    a = World.generate(WorldConfig(), random.Random(11))
    b = World.generate(WorldConfig(), random.Random(11))
    c = World.generate(WorldConfig(), random.Random(12))
    assert snapshot(a) == snapshot(b) != snapshot(c)


def test_buildings_are_flat_dry_and_spaced(world):
    assert len(world.buildings) == world.config.building_count
    taken = set()
    for b in world.buildings:
        for cell in b.cells():
            assert world.tiles.level(*cell) == b.base
            assert world.tiles.kind(*cell) in (Kind.GRASS, Kind.SAND)
            assert cell not in world.trees
            taken.add(cell)
    assert len(taken) == sum(b.width * b.depth for b in world.buildings)


def test_trees_only_on_grass_and_units_on_walkable_cells(world):
    assert world.trees and all(world.tiles.kind(*c) is Kind.GRASS for c in world.trees)
    assert len(world.units) == world.config.unit_count
    assert all(world.walkable(*u.cell) for u in world.units)


def test_add_building_rejects_bad_sites():
    w = flat_world()
    w.add_building(Building(1, 1, 2, 2, 3, 3, 0.5))
    with pytest.raises(ValueError):
        w.add_building(Building(2, 2, 2, 2, 3, 3, 0.5))     # overlaps
    with pytest.raises(ValueError):
        w.add_building(Building(7, 7, 2, 2, 3, 3, 0.5))     # leaves the map
    with pytest.raises(ValueError):
        w.add_building(Building(4, 4, 1, 1, 3, 1, 0.5))     # wrong base level
    assert w.building_at(2, 2) is w.buildings[0] and w.building_at(0, 0) is None


def test_units_walk_at_configured_speed():
    w = flat_world(width=12, height=2)
    w.units.append(Unit(0, 0.5, 0.5, (1, 0), 0.0))
    w.update(0.25, random.Random(0))
    assert math.isclose(w.units[0].x, 0.5 + w.config.unit_speed * 0.25)


def test_long_soak_keeps_units_on_walkable_ground_with_legal_steps(world):
    rng = random.Random(1)
    start = [(u.x, u.y) for u in world.units]
    for _ in range(3000):
        before = {u.id: u.cell for u in world.units}
        world.update(rng.choice((1 / 30, 1 / 60, 1 / 144)), rng)
        for u in world.units:
            assert world.walkable(*u.cell)
            assert 0 <= u.x <= world.tiles.width and 0 <= u.y <= world.tiles.height
            if u.cell != before[u.id]:
                assert abs(world.tiles.level(*u.cell) - world.tiles.level(*before[u.id])) <= world.config.max_step
    assert sum((u.x, u.y) != s for u, s in zip(world.units, start)) > len(world.units) // 2


def test_update_is_deterministic_and_validates_dt(world):
    other = World.generate(WorldConfig(), random.Random(7))
    r1, r2 = random.Random(3), random.Random(3)
    for _ in range(200):
        world.update(1 / 60, r1)
        other.update(1 / 60, r2)
    assert snapshot(world) == snapshot(other)
    with pytest.raises(ValueError):
        world.update(-1, r1)


def test_unit_box_stands_on_the_highest_ground_under_it():
    w = flat_world(level=2)
    w.tiles.set_level(3, 2, 4)
    straddling = Unit(0, 3.0, 2.5, (3, 2), 0.0)      # half on level 2, half on level 4
    assert w.unit_box(straddling).z0 == 4
    centered = Unit(1, 1.5, 1.5, (1, 1), 0.0)
    assert w.unit_box(centered).z0 == 2


def test_edits_raise_lower_and_respect_rules():
    w = flat_world(level=3)
    w.add_building(Building(0, 0, 1, 1, 2, 3, 0.1))
    w.trees.add((2, 2))
    assert w.raise_tile(4, 4) is EditResult.OK and w.tiles.level(4, 4) == 4
    assert w.lower_tile(4, 4) is EditResult.OK and w.tiles.level(4, 4) == 3
    assert w.raise_tile(0, 0) is EditResult.BUILDING
    assert w.raise_tile(-1, 0) is EditResult.OUT_OF_BOUNDS
    w.tiles.set_level(5, 5, w.config.max_level)
    assert w.raise_tile(5, 5) is EditResult.AT_LIMIT
    for _ in range(3):
        w.lower_tile(2, 2)
    assert w.tiles.kind(2, 2) is Kind.WATER and (2, 2) not in w.trees


def test_units_replan_when_the_ground_changes_under_their_target():
    w = flat_world(width=4, height=2)
    w.units.append(Unit(0, 0.5, 0.5, (1, 0), 0.0))
    w.tiles.set_level(1, 0, 0)          # target becomes water...
    w.tiles.set_level(0, 1, 0)          # ...and so does the only other neighbor
    w.update(1.0, random.Random(0))
    assert w.units[0].cell == (0, 0)    # stays put: nowhere legal to go
