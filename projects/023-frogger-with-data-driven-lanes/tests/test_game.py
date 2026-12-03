import random

import pytest

from frogger.core import (
    DeathCause,
    Died,
    Game,
    GameConfig,
    GameOver,
    HomeReached,
    Hop,
    Hopped,
    LevelCleared,
    Phase,
    load_level_data,
)
from helpers import GOAL_ROW, MEDIAN_ROW, RIVER_ROW, ROAD_ROW, TURTLE_ROW, hop_to, make_game, place


def cleared(game):
    """Remove all traffic. Spawners refill from off-screen, so with dt=0 the board stays empty."""
    for lane in game.lanes:
        place(lane)
    return game


def bridged(game):
    """Clear the road and lay logs and surfaced turtles across the whole river."""
    cleared(game)
    place(game.lanes[RIVER_ROW], 0.0, 3.5)        # length 3: covers 0-3 and 3.5-6.5
    place(game.lanes[TURTLE_ROW], 0.5, 2.5, 4.5)  # length 2: covers 0.5-6.5
    return game


def go_home(game, column):
    """From the start row: cross the road, line up on the median, then go straight up."""
    events = []
    while game.frog_row < MEDIAN_ROW:
        events += game.update(0.0, Hop.UP)
    while game.frog_x != column:
        events += game.update(0.0, Hop.LEFT if game.frog_x > column else Hop.RIGHT)
    for _ in range(GOAL_ROW - MEDIAN_ROW):
        events += game.update(0.0, Hop.UP)
    return events


# -- hopping and scoring ------------------------------------------------------------


def test_new_rows_score_once_per_life():
    game = cleared(make_game())
    assert game.update(0.0, Hop.UP) == [Hopped(3.0, ROAD_ROW)]
    assert game.score == 10
    game.update(0.0, Hop.DOWN)
    game.update(0.0, Hop.UP)
    assert game.score == 10


def test_hop_cooldown_swallows_rapid_input():
    game = cleared(make_game(config=GameConfig(hop_cooldown=0.2)))
    game.update(0.0, Hop.UP)
    assert game.update(0.1, Hop.UP) == []
    assert game.frog_row == ROAD_ROW
    game.update(0.15, Hop.UP)
    assert game.frog_row == MEDIAN_ROW


def test_cannot_hop_below_the_start_row():
    game = cleared(make_game())
    assert game.update(0.0, Hop.DOWN) == []
    assert game.frog_row == 0


def test_sideways_hops_are_clamped_to_the_board():
    game = cleared(make_game())
    for _ in range(6):
        game.update(0.0, Hop.LEFT)
    assert game.frog_x == 0.0
    for _ in range(10):
        game.update(0.0, Hop.RIGHT)
    assert game.frog_x == 6.0


# -- road ----------------------------------------------------------------------------


def test_hopping_into_a_car_squashes_the_frog():
    game = cleared(make_game())
    place(game.lanes[ROAD_ROW], 3.0)
    events = game.update(0.0, Hop.UP)
    assert events == [Hopped(3.0, ROAD_ROW), Died(DeathCause.SQUASHED, 2)]
    assert game.phase is Phase.DYING


def test_hitbox_inset_forgives_a_graze():
    game = cleared(make_game())
    place(game.lanes[ROAD_ROW], 3.9)  # overlaps the frog's cell by 0.1, inset is 0.15
    game.update(0.0, Hop.UP)
    assert game.phase is Phase.PLAYING


def test_a_car_driving_into_a_waiting_frog_kills_it():
    game = cleared(make_game())
    game.update(0.0, Hop.UP)
    place(game.lanes[ROAD_ROW], 1.0)  # moving right at 1 cell/s toward the frog at x=3
    causes = []
    for _ in range(120):
        causes += [e.cause for e in game.update(1 / 60) if isinstance(e, Died)]
    assert causes == [DeathCause.SQUASHED]


# -- river ---------------------------------------------------------------------------


def test_open_water_drowns_the_frog():
    game = cleared(make_game())
    hop_to(game, MEDIAN_ROW, Hop.UP)
    events = game.update(0.0, Hop.UP)
    assert events[-1] == Died(DeathCause.DROWNED, 2)


def test_logs_carry_the_frog_downstream():
    game = cleared(make_game())
    hop_to(game, MEDIAN_ROW, Hop.UP)
    place(game.lanes[RIVER_ROW], 2.0)
    game.update(0.0, Hop.UP)
    for _ in range(60):
        game.update(1 / 60)
    assert game.phase is Phase.PLAYING
    assert game.frog_x == pytest.approx(4.0)


def test_river_hops_keep_the_drifted_column_and_land_hops_snap_to_the_grid():
    game = cleared(make_game())
    hop_to(game, MEDIAN_ROW, Hop.UP)
    place(game.lanes[RIVER_ROW], 2.0)
    game.update(0.0, Hop.UP)
    for _ in range(18):
        game.update(1 / 60)  # drift 0.3 cells
    game.update(0.0, Hop.LEFT)
    assert game.frog_x == pytest.approx(2.3)
    game.update(0.0, Hop.DOWN)
    assert game.frog_x == 2.0


def test_riding_off_the_edge_sweeps_the_frog_away():
    game = cleared(make_game())
    hop_to(game, MEDIAN_ROW, Hop.UP)
    place(game.lanes[RIVER_ROW], 2.5)
    game.update(0.0, Hop.UP)
    deaths = []
    for _ in range(600):
        deaths += [e for e in game.update(1 / 60) if isinstance(e, Died)]
        if deaths:
            break
    assert deaths == [Died(DeathCause.SWEPT_AWAY, 2)]
    assert game.frog_center > game.data.width


def test_diving_turtles_drown_their_passenger():
    game = bridged(make_game())
    hop_to(game, TURTLE_ROW, Hop.UP)
    turtles = game.lanes[TURTLE_ROW]
    assert turtles.clock == 0.0  # phase 0: up for 2 s of a 4 s cycle
    deaths = []
    while not deaths:
        deaths = [e for e in game.update(0.05) if isinstance(e, Died)]
    assert deaths == [Died(DeathCause.DROWNED, 2)]
    assert turtles.clock == pytest.approx(2.0, abs=0.06)


# -- goal ----------------------------------------------------------------------------


def test_reaching_an_empty_bay_scores_and_resets_the_frog():
    game = bridged(make_game())
    events = go_home(game, 3)
    assert HomeReached(1, 50 + 30 * 10) in events
    assert game.homes_filled == [False, True, False]
    assert game.score == 5 * 10 + 350
    assert (game.frog_row, game.frog_x, game.lives) == (0, 3.0, 3)


def test_occupied_bays_and_hedges_kill():
    game = bridged(make_game())
    go_home(game, 3)
    assert go_home(game, 3)[-1] == Died(DeathCause.MISSED_HOME, 2)
    game.update(5.0)
    bridged(game)
    assert go_home(game, 2)[-1] == Died(DeathCause.MISSED_HOME, 1)


def test_filling_every_bay_advances_the_difficulty_curve():
    game = bridged(make_game())
    go_home(game, 1)
    go_home(game, 5)
    events = go_home(game, 3)
    assert LevelCleared(1) in events
    assert game.level == 2
    assert game.homes_filled == [False, False, False]
    assert game.difficulty.speed_scale == 2.0
    assert game.lanes[ROAD_ROW].velocity == 2.0
    assert game.time_left == 20.0
    assert game.score == 3 * (50 + 350) + 1000


def test_start_level_picks_a_point_on_the_curve():
    assert make_game(start_level=2).lanes[RIVER_ROW].min_gap == 60.0


# -- lives and timer -----------------------------------------------------------------


def test_running_out_of_time_costs_a_life():
    game = cleared(make_game())
    assert game.update(29.9) == []
    assert game.update(0.2) == [Died(DeathCause.TIMEOUT, 2)]


def test_frog_respawns_after_the_death_delay_and_ignores_input_meanwhile():
    game = cleared(make_game())
    hop_to(game, MEDIAN_ROW, Hop.UP)
    game.update(0.0, Hop.UP)  # drown
    assert game.update(0.5, Hop.UP) == []
    assert game.phase is Phase.DYING
    game.update(0.6)
    assert game.phase is Phase.PLAYING
    assert (game.frog_row, game.time_left, game.death_cause) == (0, 30.0, None)


def test_last_life_ends_the_game_and_freezes_it():
    game = cleared(make_game(config=GameConfig(lives=1, hop_cooldown=0.0)))
    hop_to(game, MEDIAN_ROW, Hop.UP)
    events = game.update(0.0, Hop.UP)
    assert events[-2:] == [Died(DeathCause.DROWNED, 0), GameOver(30)]
    assert game.phase is Phase.GAME_OVER
    assert game.update(1.0, Hop.UP) == []


# -- whole-game properties -----------------------------------------------------------


def play(game, seed, frames):
    pilot = random.Random(seed)
    for frame in range(frames):
        hop = pilot.choice(list(Hop)) if frame % 10 == 0 else None
        game.update(pilot.uniform(0.0, 1 / 30), hop)


def snapshot(game):
    return (
        game.score, game.lives, game.level, game.frog_x, game.frog_row, game.phase,
        [[m.x for m in lane.movers] for lane in game.lanes],
    )


def test_same_seed_and_inputs_replay_identically():
    data = load_level_data()
    a, b = Game(data, random.Random(7)), Game(data, random.Random(7))
    play(a, 99, 4000)
    play(b, 99, 4000)
    assert snapshot(a) == snapshot(b)


def test_soak_invariants_on_the_bundled_level():
    data = load_level_data()
    pilot = random.Random(3)
    game = Game(data, random.Random(11), start_level=8)
    for frame in range(20000):
        if game.phase is Phase.GAME_OVER:
            game = Game(data, random.Random(frame))
        hop = pilot.choice((Hop.UP, Hop.UP, Hop.LEFT, Hop.RIGHT, Hop.DOWN)) if frame % 7 == 0 else None
        game.update(pilot.uniform(0.0, 1 / 20), hop)
        assert 0 <= game.frog_row <= data.goal_row
        assert game.frog_row < data.goal_row  # the goal row always resolves immediately
        assert 0 <= game.time_left <= game.difficulty.time_limit
        for lane in game.lanes:
            assert len(lane.movers) <= 20
            for older, newer in zip(lane.movers, lane.movers[1:]):
                gap = older.x - newer.right if lane.velocity > 0 else newer.x - older.right
                assert gap >= lane.min_gap - 1e-9


def test_game_config_is_validated():
    with pytest.raises(ValueError):
        GameConfig(lives=0)
    with pytest.raises(ValueError):
        GameConfig(hitbox_inset=0.5)
    with pytest.raises(ValueError):
        GameConfig(score_home=-1)
    with pytest.raises(ValueError):
        make_game(start_level=0)
