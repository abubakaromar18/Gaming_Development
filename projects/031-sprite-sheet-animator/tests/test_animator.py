import random

import pytest

from sprite_animator.core import Animator, Clip, ClipFinished, ClipLooped, FrameEvent, PlayMode

# 10 fps keeps the arithmetic readable: every frame lasts 0.1 s.
WALK = Clip.uniform("walk", [10, 11, 12, 13], fps=10, events={1: ["step"], 3: ["step"]})
IDLE = Clip.uniform("idle", [0, 1, 2, 3], fps=10, mode=PlayMode.PING_PONG, events={3: ["top"]})
ATTACK = Clip.uniform(
    "attack", [20, 21, 22], fps=10, mode=PlayMode.ONCE, holds={1: 0.3},
    events={0: ["start"], 2: ["hit"]}, next="idle",
)
POSE = Clip.uniform("pose", [30, 31], fps=10, mode=PlayMode.ONCE)
CLIPS = {c.name: c for c in (WALK, IDLE, ATTACK, POSE)}


def animator(clip="walk", **kwargs):
    a = Animator(CLIPS, **kwargs)
    a.play(clip)
    return a


def names(events):
    return [e.name for e in events if isinstance(e, FrameEvent)]


def run_for(a, seconds, hz):
    """Drive the animator at a fixed refresh rate for exactly ``seconds``, collecting every event.

    Test durations end mid-frame (x.x5 s), so float rounding in the
    accumulated time can't decide which side of a frame boundary we stop on.
    """
    events, steps = [], int(seconds * hz)
    for _ in range(steps):
        events += a.update(1 / hz)
    events += a.update(seconds - steps / hz)
    return events


def test_frames_advance_at_the_clip_rate():
    a = animator()
    assert a.sheet_frame == 10
    a.update(0.09)
    assert a.sheet_frame == 10
    a.update(0.02)
    assert a.sheet_frame == 11
    assert a.time_in_frame == pytest.approx(0.01)


def test_events_fire_when_the_playhead_enters_their_frame():
    a = animator()
    assert a.update(0.05) == []
    assert a.update(0.06) == [FrameEvent("walk", "step", 1)]


def test_a_long_frame_fires_every_crossed_event_in_order():
    a = animator("attack")
    events = a.update(0.45)  # crosses position 1 (held 0.3 s) and lands on 2
    assert events == [FrameEvent("attack", "hit", 2)]
    a = animator()
    assert a.update(0.35) == [FrameEvent("walk", "step", 1), FrameEvent("walk", "step", 3)]


@pytest.mark.parametrize("hz", [24, 30, 60, 144, 240])
def test_playback_is_frame_rate_independent(hz):
    reference = animator()
    expected = run_for(reference, 3.05, 1000)
    a = animator()
    assert run_for(a, 3.05, hz) == expected
    assert a.sheet_frame == reference.sheet_frame


def test_random_frame_times_give_the_same_events_as_a_steady_clock():
    rng = random.Random(5)
    steady, jittery = animator(), animator()
    expected = run_for(steady, 4.05, 1000)
    events, elapsed = [], 0.0
    while elapsed < 4.05 - 1e-9:
        dt = min(rng.uniform(0.001, 0.12), 4.05 - elapsed)
        events += jittery.update(dt)
        elapsed += dt
    assert names(events) == names(expected)
    assert jittery.sheet_frame == steady.sheet_frame


def test_loop_wraps_and_reports_it():
    a = animator()
    events = a.update(0.4)
    assert ClipLooped("walk", 1) in events
    assert a.position == 0


def test_ping_pong_plays_back_and_forth_without_doubling_the_ends():
    a = animator("idle")
    seen = [a.position]
    for _ in range(12):
        a.update(0.1)
        seen.append(a.position)
    assert seen == [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0]


def test_huge_dt_skips_whole_cycles_in_one_loop_event():
    a = animator()
    events = a.update(100.05)  # 250 cycles of 0.4 s, plus 0.05 s
    loops = [e for e in events if isinstance(e, ClipLooped)]
    assert loops == [ClipLooped("walk", 250)]
    assert names(events) == ["step", "step"]  # one cycle's worth, not 500 footsteps
    assert a.position == 0
    assert a.time_in_frame == pytest.approx(0.05)


def test_once_clip_holds_its_last_frame_and_finishes_once():
    a = animator("pose")
    events = a.update(0.25)
    assert events == [ClipFinished("pose")]
    assert a.finished and a.sheet_frame == 31 and a.normalized_time == 1.0
    assert a.update(1.0) == []


def test_finished_clip_hands_leftover_time_to_its_next_clip():
    a = animator("attack")
    events = a.update(0.5 + 0.15)  # attack lasts 0.5 s; 0.15 s spill into idle
    assert events == [FrameEvent("attack", "hit", 2), ClipFinished("attack")]
    assert a.clip.name == "idle"
    assert a.position == 1
    assert a.time_in_frame == pytest.approx(0.05)


def test_next_clip_events_follow_the_finish_event():
    clips = dict(CLIPS)
    clips["idle"] = Clip.uniform("idle", [0], fps=10, events={0: ["settle"]})
    a = Animator(clips)
    a.play("attack")
    events = a.update(0.5)
    assert events[-2:] == [ClipFinished("attack"), FrameEvent("idle", "settle", 0)]


def test_play_returns_the_first_frame_events():
    a = Animator(CLIPS)
    assert a.play("attack") == [FrameEvent("attack", "start", 0)]


def test_play_same_clip_is_a_no_op_unless_restarting():
    a = animator()
    a.update(0.15)
    assert a.play("walk") == []
    assert a.position == 1
    a.play("walk", restart=True)
    assert a.position == 0 and a.time_in_frame == 0


def test_play_restarts_a_finished_once_clip():
    a = animator("pose")
    a.update(1.0)
    a.play("pose")
    assert not a.finished and a.position == 0


def test_speed_scales_time_and_zero_freezes():
    a = animator(speed=2.0)
    a.update(0.05)
    assert a.position == 1
    a.speed = 0
    a.update(10)
    assert a.position == 1


def test_pause_and_resume():
    a = animator()
    a.pause()
    assert a.update(1.0) == [] and a.position == 0
    a.resume()
    a.update(0.1)
    assert a.position == 1


def test_normalized_time_tracks_progress_through_the_cycle():
    a = animator()
    a.update(0.2)
    assert a.normalized_time == pytest.approx(0.5)


@pytest.mark.parametrize("speed", [-0.1, 100])
def test_bad_speed_is_rejected(speed):
    with pytest.raises(ValueError, match="speed"):
        Animator(CLIPS, speed=speed)


def test_bad_calls_raise_clear_errors():
    a = Animator(CLIPS)
    with pytest.raises(RuntimeError, match="call play"):
        _ = a.sheet_frame
    assert a.update(0.1) == []
    with pytest.raises(KeyError, match="unknown clip 'fly'"):
        a.play("fly")
    a.play("walk")
    with pytest.raises(ValueError, match="dt must be >= 0"):
        a.update(-0.01)
    with pytest.raises(ValueError, match="at least one clip"):
        Animator({})


def test_soak_random_switching_keeps_invariants():
    rng = random.Random(31)
    a = animator()
    for _ in range(20_000):
        if rng.random() < 0.02:
            a.play(rng.choice(list(CLIPS)), restart=rng.random() < 0.5)
        for e in a.update(rng.uniform(0, 0.2)):
            if isinstance(e, FrameEvent):
                assert e.name in CLIPS[e.clip].events[e.position]
        clip = a.clip
        assert 0 <= a.position < len(clip.frames)
        assert a.sheet_frame == clip.frames[a.position]
        assert 0 <= a.normalized_time <= 1
        if not a.finished:
            assert 0 <= a.time_in_frame < clip.durations[a.position]
