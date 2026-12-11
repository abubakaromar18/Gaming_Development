"""Events the animator reports from ``play`` and ``update``.

Returning events (instead of invoking callbacks) keeps the animator free of
side effects: the caller decides whether a "footstep" plays a sound, spawns
dust, or is just asserted on in a test.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FrameEvent:
    """A named marker on a clip position fired as the playhead entered it."""

    clip: str
    name: str
    position: int


@dataclass(frozen=True)
class ClipLooped:
    """A looping or ping-pong clip wrapped ``count`` times during one update."""

    clip: str
    count: int = 1


@dataclass(frozen=True)
class ClipFinished:
    """A 'once' clip reached the end of its last frame."""

    clip: str


AnimationEvent = FrameEvent | ClipLooped | ClipFinished
