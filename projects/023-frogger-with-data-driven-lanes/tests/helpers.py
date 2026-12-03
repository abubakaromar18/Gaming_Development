"""Small hand-built levels so rule tests can place every mover themselves."""
import copy
import random

from frogger.core import Difficulty, Game, GameConfig, Lane, Mover, parse_level_data

ROAD_ROW, MEDIAN_ROW, RIVER_ROW, TURTLE_ROW, GOAL_ROW = 1, 2, 3, 4, 5

# Gaps far wider than the board: after a test places movers by hand, the
# spawner won't add surprise traffic for the length of a test.
TINY = {
    "name": "tiny",
    "width": 7,
    "homes": [1, 3, 5],
    "lanes": [
        {"kind": "safe"},
        {"kind": "road", "sprite": "car", "direction": 1, "speed": 1.0, "length": 1, "gap": [40, 40]},
        {"kind": "safe"},
        {"kind": "river", "sprite": "log", "direction": 1, "speed": 1.0, "length": 3, "gap": [40, 40]},
        {
            "kind": "river", "sprite": "turtle", "direction": -1, "speed": 1.0, "length": 2, "gap": [40, 40],
            "dive": {"period": 4.0, "surfaced_fraction": 0.5, "warning": 1.0},
        },
        {"kind": "goal"},
    ],
    "difficulty": [
        {"level": 1, "speed_scale": 1.0, "road_gap_scale": 1.0, "river_gap_scale": 1.0, "time_limit": 30},
        {"level": 2, "speed_scale": 2.0, "road_gap_scale": 0.5, "river_gap_scale": 1.5, "time_limit": 20},
    ],
}

NEUTRAL = Difficulty(1.0, 1.0, 1.0, 30.0)


def tiny_raw():
    return copy.deepcopy(TINY)


def tiny_level():
    return parse_level_data(tiny_raw())


def make_game(seed=1, config=None, **kwargs):
    return Game(tiny_level(), random.Random(seed), config or GameConfig(hop_cooldown=0.0), **kwargs)


def place(lane: Lane, *xs: float) -> None:
    """Replace a lane's movers with movers at the given left edges."""
    lane.movers = [Mover(x, lane.spec.length) for x in xs]


def hop_to(game, row, hop):
    """Hop repeatedly with zero dt until the frog reaches ``row``."""
    while game.frog_row < row:
        game.update(0.0, hop)
