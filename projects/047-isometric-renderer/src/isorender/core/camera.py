"""Isometric camera: a focus point on the ground plane plus zoom.

Panning is expressed in *screen* pixels so W/A/S/D move the view straight
up/down/left/right, even though those directions are diagonal in tile space.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

from .projection import Projection

MIN_ZOOM = 0.35
MAX_ZOOM = 3.0


@dataclass(slots=True)
class Camera:
    base: Projection
    viewport: tuple[int, int]
    focus_x: float = 0.0      # view-space ground point at the viewport center
    focus_y: float = 0.0
    zoom: float = 1.0

    def __post_init__(self) -> None:
        if self.viewport[0] <= 0 or self.viewport[1] <= 0:
            raise ValueError("viewport must be positive")
        self.zoom = min(max(self.zoom, MIN_ZOOM), MAX_ZOOM)

    @property
    def projection(self) -> Projection:
        return self.base.scaled(self.zoom)

    def origin(self) -> tuple[float, float]:
        """Screen position of the tile-space origin."""
        fx, fy = self.projection.project(self.focus_x, self.focus_y)
        return (self.viewport[0] / 2 - fx, self.viewport[1] / 2 - fy)

    def to_screen(self, x: float, y: float, z: float = 0.0) -> tuple[float, float]:
        ox, oy = self.origin()
        sx, sy = self.projection.project(x, y, z)
        return (sx + ox, sy + oy)

    def to_relative(self, screen_x: float, screen_y: float) -> tuple[float, float]:
        """Viewport pixels -> coordinates relative to the projected origin."""
        ox, oy = self.origin()
        return (screen_x - ox, screen_y - oy)

    def pan(self, dx_px: float, dy_px: float, bounds: tuple[float, float]) -> None:
        """Move the view by screen pixels, keeping the focus on the map."""
        x, y = self.projection.unproject(dx_px, dy_px)
        self.focus_x = min(max(self.focus_x + x, 0.0), bounds[0])
        self.focus_y = min(max(self.focus_y + y, 0.0), bounds[1])

    def zoom_at(self, factor: float, screen_x: float, screen_y: float) -> None:
        """Zoom while keeping the ground point under the cursor fixed."""
        if not (math.isfinite(factor) and factor > 0):
            raise ValueError("zoom factor must be positive")
        before = self.projection.unproject(*self.to_relative(screen_x, screen_y))
        self.zoom = min(max(self.zoom * factor, MIN_ZOOM), MAX_ZOOM)
        after = self.projection.unproject(*self.to_relative(screen_x, screen_y))
        self.focus_x += before[0] - after[0]
        self.focus_y += before[1] - after[1]
