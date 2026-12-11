"""Animation clips: which frames to show, for how long, and in what order.

A clip stores per-frame durations rather than a single frame rate. Most clips
are uniform, but animators routinely "hold" a key pose (the wind-up before a
sword swing, the landing squash after a jump) and a per-frame duration list is
the simplest model that supports that.

Positions vs. sheet frames: ``frames[p]`` is the sheet frame shown at clip
*position* ``p``. Events and holds are keyed by position, so the same clip
data still works if the art is re-packed into a different sheet.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from enum import Enum
from types import MappingProxyType


class PlayMode(Enum):
    ONCE = "once"            # play to the end, hold the last frame, report finished
    LOOP = "loop"            # 0 1 2 3 0 1 2 3 ...
    PING_PONG = "ping_pong"  # 0 1 2 3 2 1 0 1 ... (end frames are not doubled)


@dataclass(frozen=True)
class Clip:
    name: str
    frames: tuple[int, ...]
    durations: tuple[float, ...]
    mode: PlayMode = PlayMode.LOOP
    events: Mapping[int, tuple[str, ...]] = field(default_factory=dict)
    next: str | None = None

    def __post_init__(self) -> None:
        if not self.name:
            raise ValueError("clip name must not be empty")
        if not self.frames:
            raise ValueError(f"clip {self.name!r}: needs at least one frame")
        if len(self.durations) != len(self.frames):
            raise ValueError(
                f"clip {self.name!r}: {len(self.frames)} frames but {len(self.durations)} durations"
            )
        if any(f < 0 for f in self.frames):
            raise ValueError(f"clip {self.name!r}: frame indices must be >= 0")
        if any(not d > 0 for d in self.durations):
            raise ValueError(f"clip {self.name!r}: every frame duration must be > 0")
        for position, names in self.events.items():
            if not 0 <= position < len(self.frames):
                raise ValueError(
                    f"clip {self.name!r}: event at position {position} is outside 0..{len(self.frames) - 1}"
                )
            if not names or any(not n for n in names):
                raise ValueError(f"clip {self.name!r}: event names at position {position} must be non-empty")
        if self.next is not None and self.mode is not PlayMode.ONCE:
            raise ValueError(f"clip {self.name!r}: only 'once' clips can have a next clip")
        # Freeze the event table so a shared Clip can't be mutated by a caller.
        object.__setattr__(self, "events", MappingProxyType(dict(self.events)))

    @classmethod
    def uniform(
        cls,
        name: str,
        frames: Iterable[int],
        fps: float,
        mode: PlayMode = PlayMode.LOOP,
        *,
        events: Mapping[int, Iterable[str]] | None = None,
        holds: Mapping[int, float] | None = None,
        next: str | None = None,
    ) -> Clip:
        """Build a clip at ``fps`` frames per second, with optional per-position holds (seconds)."""
        if not fps > 0:
            raise ValueError(f"clip {name!r}: fps must be > 0, got {fps!r}")
        frames = tuple(frames)
        durations = [1.0 / fps] * len(frames)
        for position, seconds in (holds or {}).items():
            if not 0 <= position < len(frames):
                raise ValueError(f"clip {name!r}: hold at position {position} is outside 0..{len(frames) - 1}")
            durations[position] = seconds
        table = {p: tuple(names) for p, names in (events or {}).items()}
        return cls(name, frames, tuple(durations), mode, table, next)

    def sequence(self) -> tuple[int, ...]:
        """Clip positions in playback order for one full cycle."""
        count = len(self.frames)
        if self.mode is PlayMode.PING_PONG and count > 2:
            return tuple(range(count)) + tuple(range(count - 2, 0, -1))
        return tuple(range(count))

    @property
    def cycle_duration(self) -> float:
        return sum(self.durations[p] for p in self.sequence())


def validate_transitions(clips: Mapping[str, Clip]) -> None:
    """Check every ``next`` link resolves and that no chain of 'once' clips loops forever.

    A cycle like attack -> recover -> attack would be a loop wearing a 'once'
    label, and a long frame would bounce around it without ever settling, so
    it is rejected up front. Chains therefore always end, which bounds the work
    a single ``Animator.update`` can do.
    """
    for key, clip in clips.items():
        if key != clip.name:
            raise ValueError(f"clip registered as {key!r} is named {clip.name!r}")
        if clip.next is not None and clip.next not in clips:
            raise ValueError(f"clip {clip.name!r}: next clip {clip.next!r} does not exist")
    for start in clips:
        seen = [start]
        current = clips[start].next
        while current is not None:
            if current in seen:
                chain = " -> ".join(seen + [current])
                raise ValueError(f"clip transitions form a cycle: {chain}")
            seen.append(current)
            current = clips[current].next
