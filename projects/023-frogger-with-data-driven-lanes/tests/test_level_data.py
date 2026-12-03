import json

import pytest

from frogger.core import LaneKind, LevelDataError, load_level_data, parse_level_data
from helpers import tiny_raw


def test_bundled_level_loads_and_has_the_classic_layout():
    data = load_level_data()
    assert data.width == 13
    assert data.rows == 13
    kinds = [lane.kind for lane in data.lanes]
    assert kinds[0] is LaneKind.SAFE and kinds[6] is LaneKind.SAFE
    assert kinds[1:6] == [LaneKind.ROAD] * 5
    assert kinds[7:12] == [LaneKind.RIVER] * 5
    assert kinds[12] is LaneKind.GOAL
    assert any(lane.dive for lane in data.lanes)


def test_lane_fields_are_parsed():
    lane = parse_level_data(tiny_raw()).lanes[4]
    assert (lane.sprite, lane.direction, lane.speed, lane.length) == ("turtle", -1, 1.0, 2.0)
    assert (lane.min_gap, lane.max_gap) == (40.0, 40.0)
    assert lane.dive.period == 4.0


def test_level_loads_from_a_file(tmp_path):
    path = tmp_path / "custom.json"
    path.write_text(json.dumps(tiny_raw()))
    assert load_level_data(path).name == "tiny"


def mutate(fn):
    raw = tiny_raw()
    fn(raw)
    return raw


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda r: r["lanes"][1].pop("speed"), r"lanes\[1\]\.speed: is required"),
        (lambda r: r["lanes"][1].update(kind="lava"), r"lanes\[1\]\.kind: must be one of"),
        (lambda r: r["lanes"][1].update(gap=[5, 2]), r"lanes\[1\]\.gap: min must be <= max"),
        (lambda r: r["lanes"][1].update(gap=[5]), r"lanes\[1\]\.gap: must be a \[min, max\] pair"),
        (lambda r: r["lanes"][1].update(direction=0), r"lanes\[1\]\.direction"),
        (lambda r: r["lanes"][1].update(speed=True), r"lanes\[1\]\.speed: must be a number"),
        (lambda r: r["lanes"][1].update(speed=-1), r"lanes\[1\]\.speed: must be > 0"),
        (lambda r: r["lanes"][1].update(dive={"period": 2, "surfaced_fraction": 0.5}), r"only river"),
        (lambda r: r["lanes"][4]["dive"].update(warning=3.0), r"dive\.warning"),
        (lambda r: r["lanes"][4]["dive"].update(surfaced_fraction=1.5), r"surfaced_fraction: must be <= 1"),
        (lambda r: r["lanes"][0].update(kind="road"), r"lanes\[0\]"),
        (lambda r: r["lanes"][0].update(speed=2), r"takes no mover fields"),
        (lambda r: r["lanes"][-1].update(kind="safe"), r"top row must be 'goal'"),
        (lambda r: r["lanes"][2].update(kind="goal"), r"only the top row"),
        (lambda r: r.update(homes=[1, 9]), r"homes\[1\]: column 9"),
        (lambda r: r.update(homes=[1, 1]), r"homes: columns must be unique"),
        (lambda r: r.update(width=2), r"width: must be >= 3"),
        (lambda r: r.pop("difficulty"), r"difficulty: is required"),
        (lambda r: r["difficulty"][1].update(level=1), r"strictly increasing"),
        (lambda r: r["difficulty"][0].update(time_limit=0), r"difficulty\[0\]"),
    ],
)
def test_bad_data_is_rejected_with_the_field_path(change, message):
    with pytest.raises(LevelDataError, match=message):
        parse_level_data(mutate(change))


def test_curve_that_would_close_every_road_gap_is_rejected():
    # 1.5-cell gaps x 0.5 scale = 0.75 cells: no room for a frog at level 2.
    raw = mutate(lambda r: r["lanes"][1].update(gap=[1.5, 3]))
    with pytest.raises(LevelDataError, match=r"lanes\[1\]\.gap: min gap 1.5 x road_gap_scale 0.5"):
        parse_level_data(raw)


def test_unreadable_or_malformed_files_raise_level_data_error(tmp_path):
    with pytest.raises(LevelDataError, match="cannot read"):
        load_level_data(tmp_path / "missing.json")
    broken = tmp_path / "broken.json"
    broken.write_text('{"width": 7,,}')
    with pytest.raises(LevelDataError, match="invalid JSON at line 1"):
        load_level_data(broken)


def test_top_level_must_be_an_object():
    with pytest.raises(LevelDataError, match="level: must be an object"):
        parse_level_data([1, 2, 3])
