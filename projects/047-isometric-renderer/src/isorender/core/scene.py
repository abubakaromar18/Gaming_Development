"""Builds the per-frame draw list: map space -> view space -> cull -> sort.

This is the seam between simulation and presentation. The renderer receives
plain view-space boxes tagged with what they are, already in paint order.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from .depth import DrawItem, SortStats, sort_naive, sort_topological
from .geometry import Box3
from .orientation import Orientation
from .picking import TileHit, pick_tile
from .projection import Face, Projection
from .world import World


class ItemKind(Enum):
    TERRAIN = "terrain"
    BUILDING = "building"
    TREE = "tree"
    UNIT = "unit"


class SortMode(Enum):
    TOPOLOGICAL = "topological"
    NAIVE = "naive"


@dataclass(frozen=True, slots=True)
class SceneRef:
    kind: ItemKind
    ref: object   # map cell for terrain/trees, Building for buildings, unit id for units


@dataclass(frozen=True, slots=True)
class Scene:
    order: list[DrawItem[SceneRef]]
    stats: SortStats | None    # None for the naive sort


@dataclass(frozen=True, slots=True)
class TerrainPick:
    map_cell: tuple[int, int]
    face: Face
    level: int


def _visible(projection: Projection, box: Box3, view_rect: tuple[float, float, float, float] | None) -> bool:
    if view_rect is None:
        return True
    left, top, right, bottom = projection.screen_rect(box)
    return right >= view_rect[0] and left <= view_rect[2] and bottom >= view_rect[1] and top <= view_rect[3]


def collect_items(
    world: World,
    orientation: Orientation,
    projection: Projection,
    view_rect: tuple[float, float, float, float] | None = None,
) -> list[DrawItem[SceneRef]]:
    """View-space boxes for everything whose silhouette touches ``view_rect``
    (screen coordinates relative to the projected origin; None = no culling)."""
    items: list[DrawItem[SceneRef]] = []
    tiles = world.tiles

    def add(map_box: Box3, ref: SceneRef) -> None:
        box = orientation.box_to_view(map_box)
        if _visible(projection, box, view_rect):
            items.append(DrawItem(box, ref))

    for y in range(tiles.height):
        for x in range(tiles.width):
            add(Box3.cell_column(x, y, tiles.level(x, y)), SceneRef(ItemKind.TERRAIN, (x, y)))
    for building in world.buildings:
        add(building.box(), SceneRef(ItemKind.BUILDING, building))
    for cell in sorted(world.trees):
        add(world.tree_box(cell), SceneRef(ItemKind.TREE, cell))
    for unit in world.units:
        add(world.unit_box(unit), SceneRef(ItemKind.UNIT, unit.id))
    return items


def build_scene(
    world: World,
    orientation: Orientation,
    projection: Projection,
    view_rect: tuple[float, float, float, float] | None = None,
    mode: SortMode = SortMode.TOPOLOGICAL,
) -> Scene:
    items = collect_items(world, orientation, projection, view_rect)
    if mode is SortMode.NAIVE:
        return Scene(sort_naive(items), None)
    order, stats = sort_topological(items, projection)
    return Scene(order, stats)


def pick_terrain(
    world: World, orientation: Orientation, projection: Projection, sx: float, sy: float
) -> TerrainPick | None:
    """Terrain column under a screen point (relative to the projected origin),
    ignoring props and units, reported in map coordinates."""
    vw, vh = orientation.view_size

    def level_at(vi: int, vj: int) -> int:
        return world.tiles.level(*orientation.cell_to_map(vi, vj))

    hit: TileHit | None = pick_tile(projection, sx, sy, vw, vh, level_at, world.tiles.max_level)
    if hit is None:
        return None
    return TerrainPick(orientation.cell_to_map(*hit.cell), hit.face, hit.level)
