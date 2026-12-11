import pytest

from sprite_animator.core import Clip, PlayMode, validate_transitions


def test_uniform_clip_spreads_fps_and_applies_holds():
    clip = Clip.uniform("a", [4, 5, 6], fps=10, holds={1: 0.25})
    assert clip.durations == (0.1, 0.25, 0.1)
    assert clip.cycle_duration == pytest.approx(0.45)


@pytest.mark.parametrize(
    "mode, count, expected",
    [
        (PlayMode.LOOP, 4, (0, 1, 2, 3)),
        (PlayMode.ONCE, 4, (0, 1, 2, 3)),
        (PlayMode.PING_PONG, 4, (0, 1, 2, 3, 2, 1)),
        (PlayMode.PING_PONG, 3, (0, 1, 2, 1)),
        (PlayMode.PING_PONG, 2, (0, 1)),
        (PlayMode.PING_PONG, 1, (0,)),
    ],
)
def test_sequence_per_mode(mode, count, expected):
    assert Clip.uniform("c", range(count), fps=10, mode=mode).sequence() == expected


def test_ping_pong_cycle_counts_inner_frames_twice():
    clip = Clip.uniform("p", range(4), fps=10, mode=PlayMode.PING_PONG)
    assert clip.cycle_duration == pytest.approx(0.6)


def test_event_table_is_read_only():
    clip = Clip.uniform("e", [0, 1], fps=5, events={1: ["boom"]})
    assert clip.events[1] == ("boom",)
    with pytest.raises(TypeError):
        clip.events[0] = ("nope",)


@pytest.mark.parametrize(
    "build, message",
    [
        (lambda: Clip("x", (), ()), "at least one frame"),
        (lambda: Clip("x", (0, 1), (0.1,)), "2 frames but 1 durations"),
        (lambda: Clip("x", (0,), (0.0,)), "duration must be > 0"),
        (lambda: Clip("x", (-1,), (0.1,)), "frame indices must be >= 0"),
        (lambda: Clip.uniform("x", [0], fps=0), "fps must be > 0"),
        (lambda: Clip.uniform("x", [0], fps=5, events={3: ["a"]}), "event at position 3"),
        (lambda: Clip.uniform("x", [0], fps=5, events={0: [""]}), "event names"),
        (lambda: Clip.uniform("x", [0], fps=5, holds={2: 0.1}), "hold at position 2"),
        (lambda: Clip.uniform("x", [0], fps=5, next="y"), "only 'once' clips"),
        (lambda: Clip("", (0,), (0.1,)), "name must not be empty"),
    ],
)
def test_invalid_clips_are_rejected(build, message):
    with pytest.raises(ValueError, match=message):
        build()


def once(name, next=None):
    return Clip.uniform(name, [0, 1], fps=10, mode=PlayMode.ONCE, next=next)


def test_transitions_must_resolve():
    with pytest.raises(ValueError, match="'ghost' does not exist"):
        validate_transitions({"a": once("a", "ghost")})


def test_transition_cycles_are_rejected_with_the_chain():
    clips = {"a": once("a", "b"), "b": once("b", "c"), "c": once("c", "a")}
    with pytest.raises(ValueError, match="a -> b -> c -> a"):
        validate_transitions(clips)


def test_chains_ending_in_a_loop_are_fine():
    clips = {"a": once("a", "b"), "b": once("b", "idle"), "idle": Clip.uniform("idle", [0], fps=1)}
    validate_transitions(clips)


def test_registry_key_must_match_clip_name():
    with pytest.raises(ValueError, match="registered as 'walk'"):
        validate_transitions({"walk": once("run")})
