import copy
import json

import pytest

from sprite_animator.core import (
    AnimationDataError,
    Animator,
    ClipFinished,
    FrameEvent,
    PlayMode,
    load_library,
    parse_library,
)

BASE = {
    "sheet": {"frame_width": 16, "frame_height": 16, "columns": 4, "rows": 2},
    "default": "idle",
    "clips": {
        "idle": {"frames": [0, 1], "fps": 4, "mode": "ping_pong"},
        "kick": {"frames": "4-6", "fps": 10, "mode": "once", "next": "idle",
                 "holds": {"1": 150}, "events": {"2": ["thud"]}},
    },
}

DELETE = object()


def with_change(path, value):
    raw = copy.deepcopy(BASE)
    node = raw
    *parents, leaf = path
    for key in parents:
        node = node[key]
    if value is DELETE:
        del node[leaf]
    else:
        node[leaf] = value
    return raw



def test_bundled_hero_loads_and_plays():
    lib = load_library()
    assert lib.default == "idle"
    assert set(lib.clips) == {"idle", "walk", "attack", "jump", "hurt", "spin"}
    assert lib.clips["walk"].frames == tuple(range(8, 16))
    assert lib.clips["attack"].next == "idle"
    animator = Animator(lib.clips)
    animator.play("attack")
    events = animator.update(5.0)
    assert ClipFinished("attack") in events
    assert [e.name for e in events if isinstance(e, FrameEvent)] == ["swoosh", "hit"]
    assert animator.clip.name == "idle"


def test_parsed_fields():
    lib = parse_library(BASE)
    kick = lib.clips["kick"]
    assert kick.frames == (4, 5, 6)
    assert kick.mode is PlayMode.ONCE
    assert kick.durations == pytest.approx((0.1, 0.15, 0.1))
    assert kick.events == {2: ("thud",)}
    assert lib.sheet.margin == 0


def test_descending_range_plays_backwards():
    lib = parse_library(with_change(("clips", "kick", "frames"), "6-4"))
    assert lib.clips["kick"].frames == (6, 5, 4)


def test_default_falls_back_to_first_clip():
    assert parse_library(with_change(("default",), DELETE)).default == "idle"


@pytest.mark.parametrize(
    "path, value, message",
    [
        (("sheet",), DELETE, "sheet: is required"),
        (("sheet", "columns"), DELETE, "sheet.columns: is required"),
        (("sheet", "rows"), 0, "sheet: rows must be a positive integer"),
        (("clips",), {}, "clips: must be a non-empty object"),
        (("clips", "idle"), [], "clips.idle: must be an object"),
        (("clips", "idle", "frames"), DELETE, "clips.idle.frames: is required"),
        (("clips", "idle", "frames"), [], "clips.idle.frames: must be a non-empty list"),
        (("clips", "idle", "frames"), [0, "1"], "clips.idle.frames: must be a list of integers"),
        (("clips", "idle", "frames"), "0..3", "clips.idle.frames: range must look like"),
        (("clips", "idle", "frames"), [0, 8], "clips.idle.frames: frame 8 is outside the sheet"),
        (("clips", "idle", "fps"), 0, "clips.idle.fps: must be a positive number"),
        (("clips", "idle", "fps"), True, "clips.idle.fps: must be a positive number"),
        (("clips", "idle", "mode"), "bounce", "clips.idle.mode: must be one of once, loop, ping_pong"),
        (("clips", "idle", "speed"), 2, "clips.idle.speed: is not a known clip field"),
        (("clips", "kick", "events"), [], "clips.kick.events: must be an object"),
        (("clips", "kick", "events"), {"x": ["a"]}, "clips.kick.events.x: position must be"),
        (("clips", "kick", "events"), {"3": ["a"]}, "clips.kick.events.3: position is outside 0..2"),
        (("clips", "kick", "events"), {"0": []}, "clips.kick.events.0: must be a non-empty list"),
        (("clips", "kick", "holds"), {"9": 100}, "clips.kick.holds.9: position is outside 0..2"),
        (("clips", "kick", "holds"), {"0": -5}, "clips.kick.holds.0: must be a positive number"),
        (("clips", "kick", "next"), 3, "clips.kick.next: must be a clip name"),
        (("clips", "kick", "next"), "nap", "clips: clip 'kick': next clip 'nap' does not exist"),
        (("clips", "idle", "next"), "kick", "clips.idle: clip 'idle': only 'once' clips"),
        (("default",), "nap", "default: clip 'nap' does not exist"),
    ],
)
def test_validation_errors_name_the_field(path, value, message):
    with pytest.raises(AnimationDataError) as info:
        parse_library(with_change(path, value))
    assert message in str(info.value)


def test_transition_cycle_is_reported():
    raw = with_change(("clips", "idle"), {"frames": [0], "fps": 1, "mode": "once", "next": "kick"})
    with pytest.raises(AnimationDataError, match="clips: clip transitions form a cycle"):
        parse_library(raw)


def test_top_level_must_be_an_object():
    with pytest.raises(AnimationDataError, match=r"\$: top level"):
        parse_library([1, 2])


def test_load_from_file_and_file_errors(tmp_path):
    good = tmp_path / "good.json"
    good.write_text(json.dumps(BASE))
    assert load_library(good).default == "idle"

    broken = tmp_path / "broken.json"
    broken.write_text('{"sheet": {\n  "rows": 1,\n}')
    with pytest.raises(AnimationDataError, match="invalid JSON at line 2, column 12"):
        load_library(broken)

    with pytest.raises(AnimationDataError, match="cannot read"):
        load_library(tmp_path / "missing.json")
