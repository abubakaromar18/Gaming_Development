"""The animator: a playhead that advances through clips by ``dt``.

Three properties matter more than anything else here:

1. **Time accumulates, frames don't.** The animator keeps the time spent in
   the current frame and subtracts whole frame durations from it. Leftover
   time carries into the next frame, so a 12 fps walk cycle advances the same
   at 30, 60 or 144 Hz rendering.
2. **No event is skipped.** A long frame (a hitch, a breakpoint, a slow
   machine) can cross several clip frames in one update. Every crossed frame
   still fires its events, in order. A "hit" marker that is silently stepped
   over is a sword that never deals damage.
3. **Catch-up is bounded.** After an enormous ``dt`` a looping clip skips the
   whole cycles in O(1) and reports them in a single ``ClipLooped(count)``,
   instead of replaying fifty footsteps in one frame.
"""
from __future__ import annotations

from collections.abc import Mapping

from .clip import Clip, PlayMode, validate_transitions
from .events import AnimationEvent, ClipFinished, ClipLooped, FrameEvent

MAX_SPEED = 16.0


class Animator:
    def __init__(self, clips: Mapping[str, Clip], speed: float = 1.0) -> None:
        if not clips:
            raise ValueError("an animator needs at least one clip")
        validate_transitions(clips)
        self._clips = dict(clips)
        self._clip: Clip | None = None
        self._sequence: tuple[int, ...] = ()
        self._step = 0        # index into _sequence
        self._time = 0.0      # seconds spent in the current frame
        self._finished = False
        self._paused = False
        self._speed = 1.0
        self.speed = speed

    # -- queries -----------------------------------------------------------

    @property
    def clips(self) -> Mapping[str, Clip]:
        return self._clips

    @property
    def clip(self) -> Clip | None:
        return self._clip

    @property
    def position(self) -> int:
        """Current position within the clip (an index into ``clip.frames``)."""
        self._require_clip()
        return self._sequence[self._step]

    @property
    def sheet_frame(self) -> int:
        """Sheet frame index to draw right now."""
        return self._require_clip().frames[self.position]

    @property
    def time_in_frame(self) -> float:
        return self._time

    @property
    def finished(self) -> bool:
        return self._finished

    @property
    def normalized_time(self) -> float:
        """Progress through one cycle in [0, 1]; 1.0 once a 'once' clip has finished."""
        clip = self._require_clip()
        if self._finished:
            return 1.0
        elapsed = sum(clip.durations[p] for p in self._sequence[: self._step]) + self._time
        return min(elapsed / clip.cycle_duration, 1.0)

    @property
    def paused(self) -> bool:
        return self._paused

    @property
    def speed(self) -> float:
        return self._speed

    @speed.setter
    def speed(self, value: float) -> None:
        if not 0.0 <= value <= MAX_SPEED:
            raise ValueError(f"speed must be in [0, {MAX_SPEED}], got {value!r}")
        self._speed = float(value)

    # -- control -----------------------------------------------------------

    def pause(self) -> None:
        self._paused = True

    def resume(self) -> None:
        self._paused = False

    def play(self, name: str, *, restart: bool = False) -> list[AnimationEvent]:
        """Switch to clip ``name`` and return the events of its first frame.

        Asking for the clip that is already running is a no-op unless
        ``restart`` is set. That lets game code call ``play("walk")`` every
        frame while the player holds a direction without resetting the cycle.
        """
        if name not in self._clips:
            raise KeyError(f"unknown clip {name!r}; known: {', '.join(sorted(self._clips))}")
        if not restart and self._clip is not None and self._clip.name == name and not self._finished:
            return []
        events: list[AnimationEvent] = []
        self._start(self._clips[name], 0.0, events)
        return events

    def update(self, dt: float) -> list[AnimationEvent]:
        """Advance by ``dt`` seconds (scaled by ``speed``) and return everything that happened."""
        if dt < 0:
            raise ValueError(f"dt must be >= 0, got {dt!r}")
        if self._clip is None or self._paused or self._finished:
            return []
        events: list[AnimationEvent] = []
        self._time += dt * self._speed
        self._advance(events)
        return events

    # -- internals ---------------------------------------------------------

    def _require_clip(self) -> Clip:
        if self._clip is None:
            raise RuntimeError("no clip is playing; call play() first")
        return self._clip

    def _start(self, clip: Clip, leftover: float, events: list[AnimationEvent]) -> None:
        self._clip = clip
        self._sequence = clip.sequence()
        self._step = 0
        self._time = leftover
        self._finished = False
        self._enter(events)

    def _enter(self, events: list[AnimationEvent]) -> None:
        clip = self._clip
        position = self._sequence[self._step]
        for name in clip.events.get(position, ()):
            events.append(FrameEvent(clip.name, name, position))

    def _advance(self, events: list[AnimationEvent]) -> None:
        # Terminates: each pass either consumes a positive frame duration or
        # moves along a 'next' chain, which validate_transitions keeps acyclic.
        while True:
            clip = self._clip
            duration = clip.durations[self._sequence[self._step]]
            if self._time < duration:
                return
            self._time -= duration
            self._step += 1
            if self._step < len(self._sequence):
                self._enter(events)
                continue

            if clip.mode is PlayMode.ONCE:
                leftover = self._time
                self._step -= 1
                self._time = duration
                self._finished = True
                events.append(ClipFinished(clip.name))
                if clip.next is None:
                    return
                self._start(self._clips[clip.next], leftover, events)
                continue

            # Wrapped a looping clip. Skip any further whole cycles arithmetically.
            extra, self._time = divmod(self._time, clip.cycle_duration)
            self._step = 0
            events.append(ClipLooped(clip.name, 1 + int(extra)))
            self._enter(events)
