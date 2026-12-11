"""Load a sheet layout and its clips from JSON.

Example::

    {
      "sheet": {"frame_width": 48, "frame_height": 48, "columns": 8, "rows": 5},
      "default": "idle",
      "clips": {
        "walk":   {"frames": "8-15", "fps": 12, "mode": "loop",
                   "events": {"1": ["footstep"], "5": ["footstep"]}},
        "attack": {"frames": [16, 17, 18, 19], "fps": 14, "mode": "once",
                   "holds": {"1": 200}, "next": "idle"}
      }
    }

``frames`` is a list of sheet indices or an inclusive range string (``"8-15"``,
or ``"15-8"`` to play backwards). ``holds`` are milliseconds keyed by clip
position. Every error names the offending field, e.g.
``clips.attack.holds.9: position is outside 0..3``.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Any

from .clip import Clip, PlayMode, validate_transitions
from .sheet import SheetLayout

RANGE = re.compile(r"^\s*(\d+)\s*-\s*(\d+)\s*$")
CLIP_KEYS = {"frames", "fps", "mode", "events", "holds", "next"}


class AnimationDataError(ValueError):
    """Invalid animation data. The message starts with the path of the bad field."""


@dataclass(frozen=True)
class AnimationLibrary:
    sheet: SheetLayout
    clips: dict[str, Clip]
    default: str


def _fail(path: str, message: str) -> AnimationDataError:
    return AnimationDataError(f"{path}: {message}")


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _require(obj: dict, key: str, path: str) -> Any:
    if key not in obj:
        raise _fail(f"{path}.{key}" if path else key, "is required")
    return obj[key]


def _position(key: str, path: str) -> int:
    if not key.isdigit():
        raise _fail(path, f"position must be a non-negative integer, got {key!r}")
    return int(key)


def _parse_sheet(raw: Any) -> SheetLayout:
    if not isinstance(raw, dict):
        raise _fail("sheet", "must be an object")
    fields = {}
    for key in ("frame_width", "frame_height", "columns", "rows", "margin", "spacing"):
        if key not in raw:
            if key in ("margin", "spacing"):
                continue
            raise _fail(f"sheet.{key}", "is required")
        fields[key] = raw[key]
    try:
        return SheetLayout(**fields)
    except ValueError as exc:
        raise _fail("sheet", str(exc)) from None


def _parse_frames(raw: Any, sheet: SheetLayout, path: str) -> tuple[int, ...]:
    if isinstance(raw, str):
        match = RANGE.match(raw)
        if not match:
            raise _fail(path, f"range must look like '8-15', got {raw!r}")
        first, last = int(match[1]), int(match[2])
        step = 1 if last >= first else -1
        frames = tuple(range(first, last + step, step))
    elif isinstance(raw, list) and raw:
        if not all(isinstance(f, int) and not isinstance(f, bool) for f in raw):
            raise _fail(path, "must be a list of integers")
        frames = tuple(raw)
    else:
        raise _fail(path, "must be a non-empty list of frame indices or a range string")
    for frame in frames:
        if not 0 <= frame < sheet.frame_count:
            raise _fail(path, f"frame {frame} is outside the sheet (0..{sheet.frame_count - 1})")
    return frames


def _parse_clip(name: str, raw: Any, sheet: SheetLayout) -> Clip:
    path = f"clips.{name}"
    if not isinstance(raw, dict):
        raise _fail(path, "must be an object")
    unknown = sorted(set(raw) - CLIP_KEYS)
    if unknown:
        raise _fail(f"{path}.{unknown[0]}", "is not a known clip field")

    frames = _parse_frames(_require(raw, "frames", path), sheet, f"{path}.frames")

    fps = _require(raw, "fps", path)
    if not _is_number(fps) or fps <= 0:
        raise _fail(f"{path}.fps", f"must be a positive number, got {fps!r}")

    mode_raw = raw.get("mode", "loop")
    try:
        mode = PlayMode(mode_raw)
    except ValueError:
        allowed = ", ".join(m.value for m in PlayMode)
        raise _fail(f"{path}.mode", f"must be one of {allowed}, got {mode_raw!r}") from None

    events: dict[int, list[str]] = {}
    raw_events = raw.get("events", {})
    if not isinstance(raw_events, dict):
        raise _fail(f"{path}.events", "must be an object of position -> [names]")
    for key, names in raw_events.items():
        where = f"{path}.events.{key}"
        position = _position(key, where)
        if position >= len(frames):
            raise _fail(where, f"position is outside 0..{len(frames) - 1}")
        if not isinstance(names, list) or not names or not all(isinstance(n, str) and n for n in names):
            raise _fail(where, "must be a non-empty list of event names")
        events[position] = names

    holds: dict[int, float] = {}
    raw_holds = raw.get("holds", {})
    if not isinstance(raw_holds, dict):
        raise _fail(f"{path}.holds", "must be an object of position -> milliseconds")
    for key, ms in raw_holds.items():
        where = f"{path}.holds.{key}"
        position = _position(key, where)
        if position >= len(frames):
            raise _fail(where, f"position is outside 0..{len(frames) - 1}")
        if not _is_number(ms) or ms <= 0:
            raise _fail(where, f"must be a positive number of milliseconds, got {ms!r}")
        holds[position] = ms / 1000.0

    next_clip = raw.get("next")
    if next_clip is not None and not isinstance(next_clip, str):
        raise _fail(f"{path}.next", "must be a clip name")

    try:
        return Clip.uniform(name, frames, fps, mode, events=events, holds=holds, next=next_clip)
    except ValueError as exc:
        raise _fail(path, str(exc)) from None


def parse_library(raw: Any) -> AnimationLibrary:
    if not isinstance(raw, dict):
        raise _fail("$", "top level must be an object")
    sheet = _parse_sheet(_require(raw, "sheet", ""))
    raw_clips = _require(raw, "clips", "")
    if not isinstance(raw_clips, dict) or not raw_clips:
        raise _fail("clips", "must be a non-empty object of name -> clip")
    clips = {name: _parse_clip(name, body, sheet) for name, body in raw_clips.items()}
    try:
        validate_transitions(clips)
    except ValueError as exc:
        raise _fail("clips", str(exc)) from None
    default = raw.get("default", next(iter(clips)))
    if default not in clips:
        raise _fail("default", f"clip {default!r} does not exist")
    return AnimationLibrary(sheet, clips, default)


def load_library(path: str | Path | None = None) -> AnimationLibrary:
    """Load a library from ``path``, or the bundled ``hero.json`` when ``path`` is None."""
    try:
        if path is None:
            text = resources.files("sprite_animator.data").joinpath("hero.json").read_text("utf-8")
        else:
            text = Path(path).read_text("utf-8")
    except OSError as exc:
        raise AnimationDataError(f"cannot read {path}: {exc.strerror}") from None
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as exc:
        raise AnimationDataError(f"invalid JSON at line {exc.lineno}, column {exc.colno}: {exc.msg}") from None
    return parse_library(raw)
