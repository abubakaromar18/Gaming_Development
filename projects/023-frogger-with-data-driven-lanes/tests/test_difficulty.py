import pytest

from frogger.core import Difficulty, DifficultyCurve, DifficultyPoint


def curve():
    return DifficultyCurve([
        DifficultyPoint(1, Difficulty(1.0, 1.0, 1.0, 30.0)),
        DifficultyPoint(5, Difficulty(2.0, 0.6, 1.4, 22.0)),
    ])


def test_keyframes_are_returned_exactly():
    assert curve().at(1) == Difficulty(1.0, 1.0, 1.0, 30.0)
    assert curve().at(5) == Difficulty(2.0, 0.6, 1.4, 22.0)


def test_levels_between_keyframes_are_linear_blends():
    mid = curve().at(3)
    assert mid.speed_scale == pytest.approx(1.5)
    assert mid.road_gap_scale == pytest.approx(0.8)
    assert mid.river_gap_scale == pytest.approx(1.2)
    assert mid.time_limit == pytest.approx(26.0)


def test_levels_past_the_last_keyframe_hold_its_values():
    assert curve().at(99) == curve().at(5)


def test_ramp_is_monotonic():
    speeds = [curve().at(level).speed_scale for level in range(1, 10)]
    assert speeds == sorted(speeds)


def test_single_point_curve_is_flat():
    flat = DifficultyCurve([DifficultyPoint(1, Difficulty(1.2, 0.9, 1.1, 25.0))])
    assert flat.at(1) == flat.at(40)


def test_invalid_curves_are_rejected():
    d = Difficulty(1.0, 1.0, 1.0, 30.0)
    with pytest.raises(ValueError):
        DifficultyCurve([])
    with pytest.raises(ValueError):
        DifficultyCurve([DifficultyPoint(0, d)])
    with pytest.raises(ValueError):
        DifficultyCurve([DifficultyPoint(3, d), DifficultyPoint(3, d)])
    with pytest.raises(ValueError):
        curve().at(0)


def test_difficulty_knobs_must_be_positive():
    with pytest.raises(ValueError, match="time_limit"):
        Difficulty(1.0, 1.0, 1.0, 0.0)
