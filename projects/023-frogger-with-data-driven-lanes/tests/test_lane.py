import random

import pytest

from frogger.core import Difficulty, DiveSpec, Lane, LaneKind, LaneSpec, Mover
from helpers import NEUTRAL

RIGHT = LaneSpec(LaneKind.ROAD, "car", 1, 2.0, 1.0, 2.0, 5.0)
LEFT = LaneSpec(LaneKind.ROAD, "truck", -1, 1.5, 2.0, 3.0, 4.0)
DIVERS = LaneSpec(LaneKind.RIVER, "turtle", -1, 1.0, 2.0, 2.0, 3.0, DiveSpec(4.0, 0.5, 1.0))
WIDTH = 13


def make(spec=RIGHT, difficulty=NEUTRAL, seed=3):
    return Lane(spec, WIDTH, difficulty, random.Random(seed))


def gaps(lane):
    """Empty cells between each pair of consecutive movers (older, newer)."""
    out = []
    for older, newer in zip(lane.movers, lane.movers[1:]):
        out.append(older.x - newer.right if lane.velocity > 0 else newer.x - older.right)
    return out


def run(lane, seconds, dt):
    for _ in range(round(seconds / dt)):
        lane.update(dt)


@pytest.mark.parametrize("spec", [RIGHT, LEFT])
def test_prewarm_fills_the_screen_immediately(spec):
    lane = make(spec)
    on_screen = [m for m in lane.movers if m.overlaps(0, WIDTH)]
    assert len(on_screen) >= 2
    assert all(spec.min_gap - 1e-9 <= g <= spec.max_gap + 1e-9 for g in gaps(lane))


@pytest.mark.parametrize("spec", [RIGHT, LEFT])
def test_gaps_stay_within_the_data_range_under_jittery_frame_times(spec):
    lane = make(spec)
    rng = random.Random(9)
    for _ in range(5000):
        lane.update(rng.uniform(0.0, 0.1))
        assert all(spec.min_gap - 1e-9 <= g <= spec.max_gap + 1e-9 for g in gaps(lane))


def test_movers_travel_at_lane_speed_in_lane_direction():
    lane = make(LEFT)
    tracked = lane.movers[-1]
    x0 = tracked.x
    lane.update(0.5)
    assert tracked.x == pytest.approx(x0 - 0.75)
    assert lane.velocity == -1.5


def test_spawning_is_frame_rate_independent():
    coarse, fine = make(seed=5), make(seed=5)
    run(coarse, 12.0, 1 / 30)
    run(fine, 12.0, 1 / 240)
    assert [m.x for m in coarse.movers] == pytest.approx([m.x for m in fine.movers])


def test_same_seed_same_traffic_different_seed_different_traffic():
    a, b, c = make(seed=1), make(seed=1), make(seed=2)
    for lane in (a, b, c):
        run(lane, 6.0, 1 / 60)
    assert [m.x for m in a.movers] == [m.x for m in b.movers]
    assert [m.x for m in a.movers] != [m.x for m in c.movers]


def test_movers_are_despawned_past_the_far_edge():
    lane = make(RIGHT)
    rng = random.Random(4)
    for _ in range(3000):
        lane.update(rng.uniform(0.0, 0.05))
        assert lane.movers[0].x < WIDTH  # anything fully past the edge is gone
    # Bounded: never more movers than could possibly fit with min gaps.
    assert len(lane.movers) <= WIDTH / (RIGHT.length + RIGHT.min_gap) + 2


def test_new_movers_slide_in_from_the_spawn_edge():
    lane = make(RIGHT)
    dt = 1 / 60
    known = list(lane.movers)  # hold references so ids can't be recycled
    for _ in range(2000):
        lane.update(dt)
        for m in lane.movers:
            if not any(m is k for k in known):
                known.append(m)
                # Born exactly one gap behind its predecessor, which puts it at
                # the spawn edge, at most one frame's travel into view.
                assert m.right <= lane.velocity * dt + 1e-9


def test_difficulty_scales_speed_and_gaps():
    hard = Difficulty(speed_scale=2.0, road_gap_scale=0.5, river_gap_scale=1.0, time_limit=20.0)
    lane = make(RIGHT, hard)
    assert lane.velocity == 4.0
    assert (lane.min_gap, lane.max_gap) == (1.0, 2.5)
    assert all(1.0 - 1e-9 <= g <= 2.5 + 1e-9 for g in gaps(lane))


def test_river_lanes_use_the_river_gap_scale():
    knobs = Difficulty(1.0, road_gap_scale=0.5, river_gap_scale=2.0, time_limit=20.0)
    lane = make(DIVERS, knobs)
    assert (lane.min_gap, lane.max_gap) == (4.0, 6.0)


def test_static_lanes_have_no_movers():
    lane = make(LaneSpec(LaneKind.SAFE))
    lane.update(1.0)
    assert lane.movers == [] and lane.velocity == 0.0
    assert not lane.hits(0, WIDTH)


def test_dive_cycle_surfaced_then_warning_then_submerged():
    lane = make(DIVERS)
    lane.movers = [Mover(4.0, 2.0, phase=0.0)]
    m = lane.movers[0]
    states = []
    for t in (0.5, 1.5, 2.5, 3.5, 4.5):
        lane.clock = t
        states.append((lane.is_about_to_dive(m), lane.is_submerged(m)))
    # period 4, up for 2 s, warning during the last 1 s above water
    assert states == [(False, False), (True, False), (False, True), (False, True), (False, False)]


def test_submerged_turtles_are_not_platforms():
    lane = make(DIVERS)
    lane.movers = [Mover(4.0, 2.0, phase=0.0)]
    lane.clock = 0.5
    assert lane.platform_under(5.0) is lane.movers[0]
    lane.clock = 2.5
    assert lane.platform_under(5.0) is None
    assert lane.platform_under(8.0) is None


def test_negative_dt_is_rejected():
    with pytest.raises(ValueError):
        make().update(-0.1)
