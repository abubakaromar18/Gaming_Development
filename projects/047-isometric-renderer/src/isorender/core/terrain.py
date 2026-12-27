"""Heightmap terrain: seeded value noise quantized into stepped columns.

Classic isometric games store terrain as an integer height per tile and draw
each tile as a column. Integer levels keep slopes readable and make "can a
unit step here?" a simple comparison.
"""
from __future__ import annotations

import math
import random
from enum import Enum

from .config import WorldConfig


class Kind(Enum):
    WATER = "water"
    SAND = "sand"
    GRASS = "grass"
    ROCK = "rock"
    SNOW = "snow"


def kind_for(level: int, config: WorldConfig) -> Kind:
    """Terrain type is derived from height, so editing a tile re-skins it."""
    if level < config.sea_level:
        return Kind.WATER
    if level == config.sea_level:
        return Kind.SAND
    if level <= config.sea_level + 3:
        return Kind.GRASS
    if level < config.max_level:
        return Kind.ROCK
    return Kind.SNOW


def _smoothstep(t: float) -> float:
    return t * t * (3 - 2 * t)


def value_noise(width: int, height: int, cell: float, octaves: int, rng: random.Random) -> list[float]:
    """Fractal value noise normalized to [0, 1], row-major (index y * width + x).

    Each octave is a lattice of random values, sampled with smoothstep-eased
    bilinear interpolation; octaves halve in size and amplitude.
    """
    total = [0.0] * (width * height)
    amplitude, size = 1.0, cell
    for _ in range(octaves):
        gw = int(width / size) + 2
        gh = int(height / size) + 2
        lattice = [rng.random() for _ in range(gw * gh)]
        for y in range(height):
            fy = y / size
            y0 = int(fy)
            ty = _smoothstep(fy - y0)
            for x in range(width):
                fx = x / size
                x0 = int(fx)
                tx = _smoothstep(fx - x0)
                a = lattice[y0 * gw + x0]
                b = lattice[y0 * gw + x0 + 1]
                c = lattice[(y0 + 1) * gw + x0]
                d = lattice[(y0 + 1) * gw + x0 + 1]
                top = a + (b - a) * tx
                bottom = c + (d - c) * tx
                total[y * width + x] += amplitude * (top + (bottom - top) * ty)
        amplitude *= 0.5
        size = max(size / 2, 1.0)
    lo, hi = min(total), max(total)
    span = hi - lo
    if span <= 0:
        return [0.5] * len(total)
    return [(v - lo) / span for v in total]


class TileMap:
    """Integer height per cell, row-major. Water cells are flattened to one
    level below the beach so the sea reads as a single surface."""

    def __init__(self, width: int, height: int, levels: list[int], config: WorldConfig):
        if len(levels) != width * height:
            raise ValueError("levels must have width * height entries")
        if any(not 0 <= v <= config.max_level for v in levels):
            raise ValueError("levels must be within 0..max_level")
        self.width = width
        self.height = height
        self.config = config
        self._levels = list(levels)

    @classmethod
    def generate(cls, config: WorldConfig, rng: random.Random) -> TileMap:
        noise = value_noise(config.width, config.height, config.noise_cell, config.octaves, rng)
        water = max(config.sea_level - 1, 0)
        levels = []
        for n in noise:
            # A gentle power curve widens the lowlands so the map isn't all hills.
            level = min(int(math.pow(n, 1.35) * (config.max_level + 1)), config.max_level)
            levels.append(water if level < config.sea_level else level)
        return cls(config.width, config.height, levels, config)

    def in_bounds(self, x: int, y: int) -> bool:
        return 0 <= x < self.width and 0 <= y < self.height

    def level(self, x: int, y: int) -> int:
        if not self.in_bounds(x, y):
            raise IndexError(f"cell ({x}, {y}) is outside the {self.width}x{self.height} map")
        return self._levels[y * self.width + x]

    def kind(self, x: int, y: int) -> Kind:
        return kind_for(self.level(x, y), self.config)

    def set_level(self, x: int, y: int, level: int) -> None:
        if not self.in_bounds(x, y):
            raise IndexError(f"cell ({x}, {y}) is outside the map")
        if not 0 <= level <= self.config.max_level:
            raise ValueError(f"level {level} outside 0..{self.config.max_level}")
        self._levels[y * self.width + x] = level

    @property
    def max_level(self) -> int:
        return max(self._levels)

    def levels(self) -> list[int]:
        return list(self._levels)
