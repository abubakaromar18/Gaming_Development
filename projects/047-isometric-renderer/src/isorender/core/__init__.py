"""Pure isometric core: projection, rotation, terrain, depth sorting, picking.

Imports nothing from pygame, reads no clock, and takes randomness as a
parameter, so every behavior is reproducible in tests.
"""
from .camera import MAX_ZOOM, MIN_ZOOM, Camera
from .config import WorldConfig
from .depth import DrawItem, SortStats, behind, sort_naive, sort_topological
from .geometry import Box3
from .orientation import Orientation
from .picking import TileHit, pick_drawn, pick_tile
from .projection import Face, Hexagon, Projection
from .scene import ItemKind, Scene, SceneRef, SortMode, TerrainPick, build_scene, collect_items, pick_terrain
from .terrain import Kind, TileMap, kind_for, value_noise
from .world import Building, EditResult, Unit, World

__all__ = [
    "Box3",
    "Building",
    "Camera",
    "DrawItem",
    "EditResult",
    "Face",
    "Hexagon",
    "ItemKind",
    "Kind",
    "MAX_ZOOM",
    "MIN_ZOOM",
    "Orientation",
    "Projection",
    "Scene",
    "SceneRef",
    "SortMode",
    "SortStats",
    "TerrainPick",
    "TileHit",
    "TileMap",
    "Unit",
    "World",
    "WorldConfig",
    "behind",
    "build_scene",
    "collect_items",
    "kind_for",
    "pick_drawn",
    "pick_terrain",
    "pick_tile",
    "sort_naive",
    "sort_topological",
    "value_noise",
]
