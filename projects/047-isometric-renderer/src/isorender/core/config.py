"""Validated world-generation and simulation settings."""
from __future__ import annotations

import math
from dataclasses import dataclass, replace

# Building footprints the generator picks from. The long 6x1 / 1x6 walls are
# deliberate: they are the shapes a naive per-item sort key gets wrong.
DEFAULT_FOOTPRINTS: tuple[tuple[int, int], ...] = ((2, 2), (3, 2), (2, 3), (3, 3), (4, 2), (6, 1), (1, 6))


@dataclass(frozen=True, slots=True)
class WorldConfig:
    width: int = 40
    height: int = 40
    max_level: int = 8          # tallest terrain column, in height levels
    sea_level: int = 2          # cells below this are water
    noise_cell: float = 9.0     # tiles per lattice cell of the coarsest noise octave
    octaves: int = 3
    tree_density: float = 0.12  # chance a grass cell grows a tree
    building_count: int = 7
    building_attempts: int = 400
    building_min_levels: int = 2
    building_max_levels: int = 5
    footprints: tuple[tuple[int, int], ...] = DEFAULT_FOOTPRINTS
    unit_count: int = 14
    unit_speed: float = 1.6     # tiles per second
    unit_size: float = 0.36     # unit footprint edge, in tiles
    unit_levels: float = 1.6    # unit height, in levels
    max_step: int = 1           # tallest height difference a unit will walk up or down

    def __post_init__(self) -> None:
        if self.width < 2 or self.height < 2:
            raise ValueError("map must be at least 2x2")
        if self.max_level < 1:
            raise ValueError("max_level must be >= 1")
        if not 0 <= self.sea_level <= self.max_level:
            raise ValueError("sea_level must be within 0..max_level")
        if not (math.isfinite(self.noise_cell) and self.noise_cell > 0):
            raise ValueError("noise_cell must be positive")
        if self.octaves < 1:
            raise ValueError("octaves must be >= 1")
        if not 0 <= self.tree_density <= 1:
            raise ValueError("tree_density must be in [0, 1]")
        if self.building_count < 0 or self.building_attempts < 0 or self.unit_count < 0:
            raise ValueError("counts must be non-negative")
        if not 1 <= self.building_min_levels <= self.building_max_levels:
            raise ValueError("building level range is invalid")
        if not self.footprints or any(w < 1 or d < 1 for w, d in self.footprints):
            raise ValueError("footprints must be a non-empty list of positive sizes")
        if not (self.unit_speed > 0 and 0 < self.unit_size < 1 and self.unit_levels > 0):
            raise ValueError("unit speed/size/height must be positive, size < 1 tile")
        if self.max_step < 0:
            raise ValueError("max_step must be >= 0")

    def with_changes(self, **changes: object) -> WorldConfig:
        return replace(self, **changes)
