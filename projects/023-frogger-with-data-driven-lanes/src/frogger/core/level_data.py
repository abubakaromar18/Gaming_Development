"""Level definitions: a typed schema, a validating parser, and a JSON loader.

The whole board (which rows are road or river, what drives in each lane, how
fast, how far apart, which turtles dive) and the difficulty curve come from a
JSON document. The parser turns raw JSON into frozen dataclasses and rejects
anything malformed with an error that names the exact field, e.g.
``lanes[3].gap: min must be <= max``, so a designer can fix data without
reading Python.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from enum import Enum
from importlib import resources
from pathlib import Path
from typing import Any

from .difficulty import Difficulty, DifficultyCurve, DifficultyPoint

DEFAULT_LEVEL = "classic.json"
MIN_ROAD_GAP = 1.0  # a frog is one cell wide, so traffic gaps must fit one


class LevelDataError(ValueError):
    """Raised for malformed level data; the message starts with the field path."""


class LaneKind(Enum):
    SAFE = "safe"    # grass: nothing moves, nothing kills
    ROAD = "road"    # movers are hazards
    RIVER = "river"  # movers are platforms; the water is the hazard
    GOAL = "goal"    # the top row of home bays

    @property
    def has_movers(self) -> bool:
        return self in (LaneKind.ROAD, LaneKind.RIVER)


@dataclass(frozen=True, slots=True)
class DiveSpec:
    """Turtles that periodically submerge. Each turtle group cycles every
    ``period`` seconds, staying up for ``surfaced_fraction`` of it; the last
    ``warning`` seconds above water are flagged so the renderer can telegraph
    the dive."""

    period: float
    surfaced_fraction: float
    warning: float


@dataclass(frozen=True, slots=True)
class LaneSpec:
    kind: LaneKind
    sprite: str = ""
    direction: int = 0
    speed: float = 0.0          # cells per second at speed_scale 1
    length: float = 0.0         # mover length in cells
    min_gap: float = 0.0        # empty cells between consecutive movers
    max_gap: float = 0.0
    dive: DiveSpec | None = None


@dataclass(frozen=True, slots=True)
class LevelData:
    name: str
    width: int
    homes: tuple[int, ...]
    lanes: tuple[LaneSpec, ...]   # bottom (row 0, start) to top (goal)
    difficulty: DifficultyCurve

    @property
    def rows(self) -> int:
        return len(self.lanes)

    @property
    def goal_row(self) -> int:
        return len(self.lanes) - 1


def _fail(path: str, message: str) -> LevelDataError:
    return LevelDataError(f"{path}: {message}")


def _require(obj: dict[str, Any], key: str, path: str) -> Any:
    if key not in obj:
        raise _fail(f"{path}.{key}" if path else key, "is required")
    return obj[key]


def _number(value: Any, path: str, *, positive: bool = False, minimum: float | None = None) -> float:
    # bool is an int subclass; "speed": true is almost certainly a typo.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise _fail(path, f"must be a number, got {value!r}")
    if positive and not value > 0:
        raise _fail(path, f"must be > 0, got {value}")
    if minimum is not None and value < minimum:
        raise _fail(path, f"must be >= {minimum}, got {value}")
    return float(value)


def _int(value: Any, path: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise _fail(path, f"must be an integer, got {value!r}")
    return value


def _object(value: Any, path: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise _fail(path, f"must be an object, got {type(value).__name__}")
    return value


def _list(value: Any, path: str) -> list[Any]:
    if not isinstance(value, list) or not value:
        raise _fail(path, "must be a non-empty list")
    return value


def _parse_dive(raw: Any, path: str) -> DiveSpec:
    obj = _object(raw, path)
    period = _number(_require(obj, "period", path), f"{path}.period", positive=True)
    fraction = _number(_require(obj, "surfaced_fraction", path), f"{path}.surfaced_fraction", positive=True)
    if fraction > 1:
        raise _fail(f"{path}.surfaced_fraction", f"must be <= 1, got {fraction}")
    warning = _number(obj.get("warning", 0.0), f"{path}.warning", minimum=0.0)
    if warning > period * fraction:
        raise _fail(f"{path}.warning", "must not exceed the surfaced part of the cycle")
    return DiveSpec(period, fraction, warning)


def _parse_lane(raw: Any, path: str) -> LaneSpec:
    obj = _object(raw, path)
    kind_raw = _require(obj, "kind", path)
    try:
        kind = LaneKind(kind_raw)
    except ValueError:
        options = ", ".join(k.value for k in LaneKind)
        raise _fail(f"{path}.kind", f"must be one of {options}, got {kind_raw!r}") from None
    if not kind.has_movers:
        extra = sorted(set(obj) - {"kind"})
        if extra:
            raise _fail(path, f"a {kind.value} lane takes no mover fields, got {extra}")
        return LaneSpec(kind)

    sprite = _require(obj, "sprite", path)
    if not isinstance(sprite, str) or not sprite:
        raise _fail(f"{path}.sprite", "must be a non-empty string")
    direction = _int(_require(obj, "direction", path), f"{path}.direction")
    if direction not in (-1, 1):
        raise _fail(f"{path}.direction", f"must be -1 (left) or 1 (right), got {direction}")
    speed = _number(_require(obj, "speed", path), f"{path}.speed", positive=True)
    length = _number(_require(obj, "length", path), f"{path}.length", positive=True)

    gap = _require(obj, "gap", path)
    if not isinstance(gap, list) or len(gap) != 2:
        raise _fail(f"{path}.gap", "must be a [min, max] pair")
    lo = _number(gap[0], f"{path}.gap[0]", positive=True)
    hi = _number(gap[1], f"{path}.gap[1]", positive=True)
    if lo > hi:
        raise _fail(f"{path}.gap", f"min must be <= max, got [{lo}, {hi}]")

    dive = None
    if "dive" in obj:
        if kind is not LaneKind.RIVER:
            raise _fail(f"{path}.dive", "only river platforms can dive")
        dive = _parse_dive(obj["dive"], f"{path}.dive")
    return LaneSpec(kind, sprite, direction, speed, length, lo, hi, dive)


def _parse_difficulty(raw: Any, path: str) -> DifficultyCurve:
    points = []
    for i, item in enumerate(_list(raw, path)):
        p = f"{path}[{i}]"
        obj = _object(item, p)
        level = _int(_require(obj, "level", p), f"{p}.level")
        try:
            knobs = Difficulty(
                speed_scale=_number(_require(obj, "speed_scale", p), f"{p}.speed_scale"),
                road_gap_scale=_number(_require(obj, "road_gap_scale", p), f"{p}.road_gap_scale"),
                river_gap_scale=_number(_require(obj, "river_gap_scale", p), f"{p}.river_gap_scale"),
                time_limit=_number(_require(obj, "time_limit", p), f"{p}.time_limit"),
            )
        except ValueError as exc:
            if isinstance(exc, LevelDataError):
                raise
            raise _fail(p, str(exc)) from None
        points.append(DifficultyPoint(level, knobs))
    try:
        return DifficultyCurve(points)
    except ValueError as exc:
        raise _fail(path, str(exc)) from None


def parse_level_data(raw: Any) -> LevelData:
    """Validate a decoded JSON document and build a :class:`LevelData`."""
    obj = _object(raw, "level")
    name = obj.get("name", "Untitled")
    if not isinstance(name, str):
        raise _fail("name", "must be a string")
    width = _int(_require(obj, "width", ""), "width")
    if width < 3:
        raise _fail("width", f"must be >= 3, got {width}")

    homes_raw = _list(_require(obj, "homes", ""), "homes")
    homes = tuple(_int(h, f"homes[{i}]") for i, h in enumerate(homes_raw))
    for i, h in enumerate(homes):
        if not 0 <= h < width:
            raise _fail(f"homes[{i}]", f"column {h} is outside 0..{width - 1}")
    if len(set(homes)) != len(homes):
        raise _fail("homes", "columns must be unique")

    lanes = tuple(_parse_lane(lane, f"lanes[{i}]") for i, lane in enumerate(_list(_require(obj, "lanes", ""), "lanes")))
    if len(lanes) < 3:
        raise _fail("lanes", "need at least a start row, one lane, and a goal row")
    if lanes[0].kind is not LaneKind.SAFE:
        raise _fail("lanes[0]", "the bottom row is the start and must be 'safe'")
    if lanes[-1].kind is not LaneKind.GOAL:
        raise _fail(f"lanes[{len(lanes) - 1}]", "the top row must be 'goal'")
    for i, lane in enumerate(lanes[:-1]):
        if lane.kind is LaneKind.GOAL:
            raise _fail(f"lanes[{i}]", "only the top row may be 'goal'")

    curve = _parse_difficulty(_require(obj, "difficulty", ""), "difficulty")
    # Cross-check data against the curve: the densest traffic the curve can
    # produce must still leave a frog-sized hole, or some level is unwinnable.
    tightest = min(p.difficulty.road_gap_scale for p in curve.points)
    for i, lane in enumerate(lanes):
        if lane.kind is LaneKind.ROAD and lane.min_gap * tightest < MIN_ROAD_GAP:
            raise _fail(
                f"lanes[{i}].gap",
                f"min gap {lane.min_gap} x road_gap_scale {tightest} is under {MIN_ROAD_GAP} cell",
            )
    return LevelData(name, width, homes, lanes, curve)


def load_level_data(path: str | Path | None = None) -> LevelData:
    """Load a level from ``path``, or the bundled default when ``path`` is None."""
    try:
        if path is None:
            text = resources.files("frogger").joinpath("data").joinpath(DEFAULT_LEVEL).read_text(encoding="utf-8")
        else:
            text = Path(path).read_text(encoding="utf-8")
    except OSError as exc:
        raise LevelDataError(f"cannot read level file: {exc}") from exc
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as exc:
        raise LevelDataError(f"invalid JSON at line {exc.lineno}, column {exc.colno}: {exc.msg}") from exc
    return parse_level_data(raw)
