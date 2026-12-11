"""Sprite sheet geometry: turning a frame index into a source rectangle.

A sprite sheet is one image holding every animation frame in a grid. Packing
frames together means one texture upload and one texture bind for the whole
character, and an animation becomes nothing more than a list of indices into
the grid. This module is pure arithmetic, so it knows nothing about pixels.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Rect:
    x: int
    y: int
    w: int
    h: int


@dataclass(frozen=True)
class SheetLayout:
    """A uniform grid of frames, read left-to-right, top-to-bottom.

    ``margin`` is the border around the whole grid and ``spacing`` the gutter
    between neighbouring frames. Artists add gutters so texture filtering at a
    frame's edge never samples pixels from the frame next door ("bleeding").
    """

    frame_width: int
    frame_height: int
    columns: int
    rows: int
    margin: int = 0
    spacing: int = 0

    def __post_init__(self) -> None:
        for name in ("frame_width", "frame_height", "columns", "rows"):
            value = getattr(self, name)
            if not isinstance(value, int) or isinstance(value, bool) or value < 1:
                raise ValueError(f"{name} must be a positive integer, got {value!r}")
        for name in ("margin", "spacing"):
            value = getattr(self, name)
            if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                raise ValueError(f"{name} must be a non-negative integer, got {value!r}")

    @property
    def frame_count(self) -> int:
        return self.columns * self.rows

    @property
    def image_size(self) -> tuple[int, int]:
        """Pixel size of the whole sheet, including margin and gutters."""
        width = 2 * self.margin + self.columns * self.frame_width + (self.columns - 1) * self.spacing
        height = 2 * self.margin + self.rows * self.frame_height + (self.rows - 1) * self.spacing
        return width, height

    def cell(self, index: int) -> tuple[int, int]:
        """(column, row) of a frame index."""
        self._check(index)
        return index % self.columns, index // self.columns

    def frame_rect(self, index: int) -> Rect:
        col, row = self.cell(index)
        return Rect(
            self.margin + col * (self.frame_width + self.spacing),
            self.margin + row * (self.frame_height + self.spacing),
            self.frame_width,
            self.frame_height,
        )

    def _check(self, index: int) -> None:
        if not 0 <= index < self.frame_count:
            raise IndexError(f"frame {index} is outside the sheet (0..{self.frame_count - 1})")
