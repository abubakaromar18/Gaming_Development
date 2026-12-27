import random

import pytest

from isorender.core import Kind, TileMap, WorldConfig, kind_for, value_noise


def test_noise_is_seeded_and_normalized():
    a = value_noise(20, 15, 5.0, 3, random.Random(9))
    b = value_noise(20, 15, 5.0, 3, random.Random(9))
    c = value_noise(20, 15, 5.0, 3, random.Random(10))
    assert a == b and a != c
    assert min(a) == 0.0 and max(a) == 1.0
    assert len(a) == 300


def test_noise_is_smooth_between_neighbors():
    n = value_noise(30, 30, 10.0, 1, random.Random(2))
    steps = [abs(n[y * 30 + x] - n[y * 30 + x + 1]) for y in range(30) for x in range(29)]
    assert max(steps) < 0.35


def test_kind_thresholds():
    cfg = WorldConfig(max_level=8, sea_level=2)
    assert [kind_for(level, cfg) for level in range(9)] == [
        Kind.WATER, Kind.WATER, Kind.SAND, Kind.GRASS, Kind.GRASS, Kind.GRASS, Kind.ROCK, Kind.ROCK, Kind.SNOW,
    ]


def test_generated_map_is_in_range_with_a_flat_sea():
    cfg = WorldConfig(width=30, height=20)
    tiles = TileMap.generate(cfg, random.Random(3))
    levels = tiles.levels()
    assert all(0 <= v <= cfg.max_level for v in levels)
    water = [v for v in levels if v < cfg.sea_level]
    assert water and set(water) == {cfg.sea_level - 1}
    assert tiles.max_level > cfg.sea_level


def test_tilemap_validation_and_access():
    cfg = WorldConfig(width=2, height=2)
    with pytest.raises(ValueError):
        TileMap(2, 2, [0, 0, 0], cfg)
    with pytest.raises(ValueError):
        TileMap(2, 2, [0, 0, 0, 99], cfg)
    tiles = TileMap(2, 2, [0, 1, 2, 3], cfg)
    assert tiles.level(1, 1) == 3 and tiles.kind(0, 1) is Kind.SAND
    with pytest.raises(IndexError):
        tiles.level(2, 0)
    with pytest.raises(ValueError):
        tiles.set_level(0, 0, cfg.max_level + 1)


@pytest.mark.parametrize(
    "changes",
    [{"width": 1}, {"sea_level": 99}, {"octaves": 0}, {"tree_density": 2}, {"unit_size": 1.5}, {"footprints": ()},
     {"building_min_levels": 4, "building_max_levels": 2}, {"noise_cell": 0}],
)
def test_config_rejects_bad_values(changes):
    with pytest.raises(ValueError):
        WorldConfig(**changes)
