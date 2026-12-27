"""Procedural pygame drawing of a sorted scene. No assets: every tile, wall,
tree and unit is filled polygons and circles computed from its box."""
from __future__ import annotations

import colorsys
import math

import pygame

from ..core import (
    Box3,
    Camera,
    DrawItem,
    Face,
    ItemKind,
    Kind,
    Scene,
    SceneRef,
    TerrainPick,
    World,
    kind_for,
)

Color = tuple[int, int, int]

BACKGROUND: Color = (24, 26, 38)
KIND_COLORS: dict[Kind, Color] = {
    Kind.WATER: (52, 110, 178),
    Kind.SAND: (214, 196, 136),
    Kind.GRASS: (96, 164, 82),
    Kind.ROCK: (130, 124, 118),
    Kind.SNOW: (232, 236, 242),
}
# Fixed light from the upper left of the screen: tops brightest, the right
# face (facing away from the light) darkest.
FACE_SHADE = {Face.TOP: 1.0, Face.LEFT: 0.78, Face.RIGHT: 0.6}
HOVER_TERRAIN: Color = (90, 230, 255)
HOVER_OBJECT: Color = (255, 255, 255)
SELECTED: Color = (255, 214, 64)
HUD_TEXT: Color = (230, 232, 240)
HUD_BACK = (0, 0, 0, 150)


def shade(color: Color, factor: float) -> Color:
    return tuple(max(0, min(255, int(c * factor))) for c in color)  # type: ignore[return-value]


def hue_color(hue: float, sat: float, val: float) -> Color:
    r, g, b = colorsys.hsv_to_rgb(hue, sat, val)
    return (int(r * 255), int(g * 255), int(b * 255))


class Renderer:
    def __init__(self, surface: pygame.Surface):
        self.surface = surface
        self.font = pygame.font.Font(None, 20)

    def _screen(self, camera: Camera, points: list[tuple[float, float]]) -> list[tuple[float, float]]:
        ox, oy = camera.origin()
        return [(x + ox, y + oy) for x, y in points]

    def _box(self, camera: Camera, box: Box3, colors: dict[Face, Color], outline: Color | None = None) -> None:
        faces = camera.projection.faces(box)
        for face in (Face.LEFT, Face.RIGHT, Face.TOP):
            pts = self._screen(camera, faces[face])
            pygame.draw.polygon(self.surface, colors[face], pts)
            if outline is not None:
                pygame.draw.polygon(self.surface, outline, pts, 1)

    def draw(
        self,
        world: World,
        camera: Camera,
        scene: Scene,
        hover_terrain: TerrainPick | None,
        hover_item: DrawItem[SceneRef] | None,
        hover_face: Face | None,
        selected_unit: int | None,
        show_grid: bool,
        time_s: float,
    ) -> None:
        self.surface.fill(BACKGROUND)
        for item in scene.order:
            kind = item.payload.kind
            if kind is ItemKind.TERRAIN:
                self._terrain(world, camera, item, show_grid, time_s)
            elif kind is ItemKind.BUILDING:
                self._building(camera, item)
            elif kind is ItemKind.TREE:
                self._tree(camera, item.box)
            else:
                unit_id = item.payload.ref
                hue = world.units[unit_id].hue
                outline = SELECTED if unit_id == selected_unit else None
                color = hue_color(hue, 0.75, 0.95)
                self._box(camera, item.box, {f: shade(color, s) for f, s in FACE_SHADE.items()}, outline)
        if hover_terrain is not None:
            self._outline_terrain(world, camera, scene, hover_terrain)
        if hover_item is not None and hover_face is not None and hover_item.payload.kind is not ItemKind.TERRAIN:
            pts = self._screen(camera, camera.projection.faces(hover_item.box)[hover_face])
            pygame.draw.polygon(self.surface, HOVER_OBJECT, pts, 2)

    def _terrain(self, world: World, camera: Camera, item: DrawItem[SceneRef], grid: bool, time_s: float) -> None:
        x, y = item.payload.ref  # type: ignore[misc]
        level = world.tiles.level(x, y)
        kind = kind_for(level, world.config)
        base = KIND_COLORS[kind]
        if kind is Kind.WATER:
            # Deeper water is darker; a slow shimmer sweeps across the sea.
            depth = world.config.sea_level - level
            ripple = 0.06 * math.sin((x + y) * 0.45 + time_s * 1.6)
            base = shade(base, 1.0 - 0.12 * (depth - 1) + ripple)
        else:
            base = shade(base, 0.86 + 0.04 * level)
        colors = {f: shade(base, s) for f, s in FACE_SHADE.items()}
        self._box(camera, item.box, colors, shade(base, 0.82) if grid else None)

    def _building(self, camera: Camera, item: DrawItem[SceneRef]) -> None:
        building = item.payload.ref
        wall = hue_color(building.hue, 0.35, 0.82)  # type: ignore[attr-defined]
        colors = {Face.TOP: hue_color(building.hue, 0.55, 0.55), Face.LEFT: shade(wall, 0.9), Face.RIGHT: shade(wall, 0.7)}  # type: ignore[attr-defined]
        self._box(camera, item.box, colors, (30, 30, 36))
        # One band per storey on the side faces sells the height.
        b = item.box
        line = shade(wall, 0.5)
        for level in range(int(b.z0) + 1, int(b.z1)):
            for start, end in (((b.x0, b.y1), (b.x1, b.y1)), ((b.x1, b.y0), (b.x1, b.y1))):
                a = camera.to_screen(start[0], start[1], level)
                c = camera.to_screen(end[0], end[1], level)
                pygame.draw.line(self.surface, line, a, c, 1)

    def _tree(self, camera: Camera, b: Box3) -> None:
        cx, cy, _ = b.center
        trunk_half = (b.x1 - b.x0) * 0.13
        trunk = Box3(cx - trunk_half, cy - trunk_half, b.z0, cx + trunk_half, cy + trunk_half, b.z0 + (b.z1 - b.z0) * 0.45)
        bark = (110, 78, 48)
        self._box(camera, trunk, {f: shade(bark, s) for f, s in FACE_SHADE.items()})
        proj = camera.projection
        radius = max(2, int(proj.tile_width * (b.x1 - b.x0) * 0.42))
        sx, sy = camera.to_screen(cx, cy, b.z0 + (b.z1 - b.z0) * 0.68)
        pygame.draw.circle(self.surface, (40, 102, 52), (sx, sy), radius)
        pygame.draw.circle(self.surface, (66, 140, 70), (sx - radius * 0.25, sy - radius * 0.3), radius * 0.62)

    def _outline_terrain(self, world: World, camera: Camera, scene: Scene, pick: TerrainPick) -> None:
        for item in scene.order:
            if item.payload.kind is ItemKind.TERRAIN and item.payload.ref == pick.map_cell:
                pts = self._screen(camera, camera.projection.faces(item.box)[pick.face])
                pygame.draw.polygon(self.surface, HOVER_TERRAIN, pts, 2)
                return

    def hud(self, lines: list[str]) -> None:
        rendered = [self.font.render(text, True, HUD_TEXT) for text in lines]
        width = max(r.get_width() for r in rendered) + 16
        height = sum(r.get_height() + 2 for r in rendered) + 12
        panel = pygame.Surface((width, height), pygame.SRCALPHA)
        panel.fill(HUD_BACK)
        self.surface.blit(panel, (8, 8))
        y = 14
        for r in rendered:
            self.surface.blit(r, (16, y))
            y += r.get_height() + 2
