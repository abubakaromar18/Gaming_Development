"""The simulated world: terrain, static props, wandering units, and edits.

Everything here is in *map* space and knows nothing about the camera or the
view rotation. The scene builder turns it into view-space boxes each frame.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass
from enum import Enum

from .config import WorldConfig
from .geometry import Box3
from .terrain import Kind, TileMap

TREE_SIZE = 0.62
TREE_LEVELS = 2.6
NEIGHBORS = ((1, 0), (-1, 0), (0, 1), (0, -1))


@dataclass(frozen=True, slots=True)
class Building:
    x: int
    y: int
    width: int
    depth: int
    levels: int
    base: int     # terrain level it stands on (footprints are always flat)
    hue: float    # 0..1, picked by the generator so each building differs

    def cells(self) -> list[tuple[int, int]]:
        return [(self.x + i, self.y + j) for j in range(self.depth) for i in range(self.width)]

    def box(self) -> Box3:
        return Box3(self.x, self.y, self.base, self.x + self.width, self.y + self.depth, self.base + self.levels)


@dataclass(slots=True)
class Unit:
    """A walker that hops between neighboring walkable cells."""

    id: int
    x: float          # footprint center, map space
    y: float
    target: tuple[int, int]
    hue: float

    @property
    def cell(self) -> tuple[int, int]:
        return (int(self.x // 1), int(self.y // 1))


class EditResult(Enum):
    OK = "ok"
    OUT_OF_BOUNDS = "out of bounds"
    BUILDING = "a building stands here"
    AT_LIMIT = "already at the height limit"


class World:
    def __init__(self, config: WorldConfig, tiles: TileMap):
        self.config = config
        self.tiles = tiles
        self.buildings: list[Building] = []
        self.trees: set[tuple[int, int]] = set()
        self.units: list[Unit] = []
        self._building_at: dict[tuple[int, int], int] = {}

    # -- generation -----------------------------------------------------------

    @classmethod
    def generate(cls, config: WorldConfig, rng: random.Random) -> World:
        world = cls(config, TileMap.generate(config, rng))
        world._place_buildings(rng)
        world._plant_trees(rng)
        world._spawn_units(rng)
        return world

    def add_building(self, building: Building) -> None:
        cells = building.cells()
        for cx, cy in cells:
            if not self.tiles.in_bounds(cx, cy):
                raise ValueError(f"building footprint leaves the map at ({cx}, {cy})")
            if (cx, cy) in self._building_at:
                raise ValueError(f"cell ({cx}, {cy}) already has a building")
            if self.tiles.level(cx, cy) != building.base:
                raise ValueError("building footprint must be flat at its base level")
        index = len(self.buildings)
        self.buildings.append(building)
        for cell in cells:
            self._building_at[cell] = index
            self.trees.discard(cell)

    def _place_buildings(self, rng: random.Random) -> None:
        cfg = self.config
        for _ in range(cfg.building_attempts):
            if len(self.buildings) >= cfg.building_count:
                return
            w, d = rng.choice(cfg.footprints)
            if w > self.tiles.width or d > self.tiles.height:
                continue
            x = rng.randrange(0, self.tiles.width - w + 1)
            y = rng.randrange(0, self.tiles.height - d + 1)
            base = self.tiles.level(x, y)
            if self._site_ok(x, y, w, d, base):
                levels = rng.randint(cfg.building_min_levels, cfg.building_max_levels)
                self.add_building(Building(x, y, w, d, levels, base, rng.random()))

    def _site_ok(self, x: int, y: int, w: int, d: int, base: int) -> bool:
        """Flat, dry, and with a one-tile gap to other buildings."""
        for cy in range(y, y + d):
            for cx in range(x, x + w):
                if self.tiles.level(cx, cy) != base or self.tiles.kind(cx, cy) not in (Kind.GRASS, Kind.SAND):
                    return False
        for cy in range(y - 1, y + d + 1):
            for cx in range(x - 1, x + w + 1):
                if (cx, cy) in self._building_at:
                    return False
        return True

    def _plant_trees(self, rng: random.Random) -> None:
        for y in range(self.tiles.height):
            for x in range(self.tiles.width):
                roll = rng.random()
                if self.tiles.kind(x, y) is Kind.GRASS and (x, y) not in self._building_at and roll < self.config.tree_density:
                    self.trees.add((x, y))

    def _spawn_units(self, rng: random.Random) -> None:
        open_cells = [
            (x, y) for y in range(self.tiles.height) for x in range(self.tiles.width) if self.walkable(x, y)
        ]
        for uid in range(min(self.config.unit_count, len(open_cells))):
            cx, cy = open_cells.pop(rng.randrange(len(open_cells)))
            self.units.append(Unit(uid, cx + 0.5, cy + 0.5, (cx, cy), rng.random()))

    # -- queries --------------------------------------------------------------

    def building_at(self, x: int, y: int) -> Building | None:
        index = self._building_at.get((x, y))
        return None if index is None else self.buildings[index]

    def walkable(self, x: int, y: int) -> bool:
        return (
            self.tiles.in_bounds(x, y)
            and self.tiles.kind(x, y) is not Kind.WATER
            and (x, y) not in self._building_at
            and (x, y) not in self.trees
        )

    def can_step(self, a: tuple[int, int], b: tuple[int, int]) -> bool:
        if not self.walkable(*b):
            return False
        return abs(self.tiles.level(*a) - self.tiles.level(*b)) <= self.config.max_step

    def tree_box(self, cell: tuple[int, int]) -> Box3:
        x, y = cell
        inset = (1 - TREE_SIZE) / 2
        base = self.tiles.level(x, y)
        return Box3(x + inset, y + inset, base, x + 1 - inset, y + 1 - inset, base + TREE_LEVELS)

    def unit_box(self, unit: Unit) -> Box3:
        """A unit stands on the highest ground under its footprint, so its box
        never sinks into a neighboring column while it crosses a step."""
        half = self.config.unit_size / 2
        x0, y0, x1, y1 = unit.x - half, unit.y - half, unit.x + half, unit.y + half
        base = max(
            self.tiles.level(cx, cy)
            for cy in range(int(y0 // 1), int(math.ceil(y1)))
            for cx in range(int(x0 // 1), int(math.ceil(x1)))
            if self.tiles.in_bounds(cx, cy)
        )
        return Box3(x0, y0, base, x1, y1, base + self.config.unit_levels)

    # -- simulation -----------------------------------------------------------

    def update(self, dt: float, rng: random.Random) -> None:
        if dt < 0 or not math.isfinite(dt):
            raise ValueError(f"dt must be a non-negative number, got {dt!r}")
        for unit in self.units:
            self._walk(unit, dt, rng)

    def _walk(self, unit: Unit, dt: float, rng: random.Random) -> None:
        budget = self.config.unit_speed * dt
        while budget > 0:
            if not self.walkable(*unit.target):
                unit.target = unit.cell        # the world changed under the plan
            tx, ty = unit.target[0] + 0.5, unit.target[1] + 0.5
            dx, dy = tx - unit.x, ty - unit.y
            dist = math.hypot(dx, dy)
            if dist <= budget:
                unit.x, unit.y = tx, ty
                budget -= dist
                options = [
                    (unit.target[0] + ox, unit.target[1] + oy)
                    for ox, oy in NEIGHBORS
                    if self.can_step(unit.target, (unit.target[0] + ox, unit.target[1] + oy))
                ]
                if not options:
                    return
                unit.target = rng.choice(options)
            else:
                unit.x += dx / dist * budget
                unit.y += dy / dist * budget
                return

    # -- editing --------------------------------------------------------------

    def raise_tile(self, x: int, y: int) -> EditResult:
        return self._edit(x, y, +1)

    def lower_tile(self, x: int, y: int) -> EditResult:
        return self._edit(x, y, -1)

    def _edit(self, x: int, y: int, delta: int) -> EditResult:
        if not self.tiles.in_bounds(x, y):
            return EditResult.OUT_OF_BOUNDS
        if (x, y) in self._building_at:
            return EditResult.BUILDING
        level = self.tiles.level(x, y) + delta
        if not 0 <= level <= self.config.max_level:
            return EditResult.AT_LIMIT
        self.tiles.set_level(x, y, level)
        if self.tiles.kind(x, y) is not Kind.GRASS:
            self.trees.discard((x, y))   # trees only survive on grass
        return EditResult.OK
