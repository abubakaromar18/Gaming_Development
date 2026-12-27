"""pygame shell: window, input, main loop, CLI.

The only module that reads the wall clock or input devices. It turns them
into ``dt``, camera moves and edit calls on the core, then hands the sorted
scene to the renderer.
"""
from __future__ import annotations

import argparse
import random
import time

import pygame

from ..core import (
    Camera,
    EditResult,
    ItemKind,
    Orientation,
    Projection,
    Scene,
    SortMode,
    World,
    WorldConfig,
    build_scene,
    pick_drawn,
    pick_terrain,
)
from .renderer import Renderer

MAX_DT = 1 / 20
HEADLESS_DT = 1 / 60
PAN_SPEED = 700.0      # screen pixels per second
ZOOM_STEP = 1.12
CULL_MARGIN = 64       # pixels beyond the viewport still built, so tall items don't pop


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="isorender", description="Isometric renderer with depth sorting and picking")
    p.add_argument("--seed", type=int, default=7, help="terrain, props and unit seed")
    p.add_argument("--map", type=int, default=40, help="map edge length in tiles")
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=720)
    p.add_argument("--frames", type=int, default=0, help="run N frames with a scripted autopilot, then exit")
    args = p.parse_args(argv)
    if args.width <= 0 or args.height <= 0:
        p.error("--width and --height must be positive")
    if args.map < 2:
        p.error("--map must be >= 2")
    if args.frames < 0:
        p.error("--frames must be >= 0")
    return args


class App:
    def __init__(self, args: argparse.Namespace, surface: pygame.Surface):
        self.args = args
        self.surface = surface
        self.renderer = Renderer(surface)
        self.seed = args.seed
        self.mode = SortMode.TOPOLOGICAL
        self.show_grid = True
        self.paused = False
        self.selected: int | None = None
        self.message = ""
        self.time_s = 0.0
        self.sort_ms = 0.0
        self.regenerate()

    def regenerate(self) -> None:
        self.config = WorldConfig(width=self.args.map, height=self.args.map)
        self.rng = random.Random(self.seed)
        self.world = World.generate(self.config, self.rng)
        self.orientation = Orientation(0, self.config.width, self.config.height)
        vw, vh = self.orientation.view_size
        self.camera = Camera(Projection(), self.surface.get_size(), vw / 2, vh / 2)
        self.selected = None

    # -- actions ----------------------------------------------------------------

    def rotate(self, step: int) -> None:
        """Quarter-turn the view, keeping the same map point centered."""
        mx, my = self.orientation.to_map(self.camera.focus_x, self.camera.focus_y)
        self.orientation = self.orientation.rotated(step)
        self.camera.focus_x, self.camera.focus_y = self.orientation.to_view(mx, my)

    def toggle_mode(self) -> None:
        self.mode = SortMode.NAIVE if self.mode is SortMode.TOPOLOGICAL else SortMode.TOPOLOGICAL

    def click(self, pos: tuple[int, int], button: int, scene: Scene) -> None:
        rel = self.camera.to_relative(*pos)
        proj = self.camera.projection
        if button == 1:
            hit = pick_drawn(scene.order, proj, *rel)
            if hit is not None and hit[0].payload.kind is ItemKind.UNIT:
                self.selected = hit[0].payload.ref
                self.message = f"selected unit {self.selected}"
                return
        terrain = pick_terrain(self.world, self.orientation, proj, *rel)
        if terrain is None:
            return
        edit = self.world.raise_tile if button == 1 else self.world.lower_tile
        result = edit(*terrain.map_cell)
        verb = "raised" if button == 1 else "lowered"
        self.message = f"{verb} {terrain.map_cell}" if result is EditResult.OK else f"can't edit: {result.value}"

    # -- frame ------------------------------------------------------------------

    def build(self) -> Scene:
        w, h = self.surface.get_size()
        ox, oy = self.camera.origin()
        view = (-ox - CULL_MARGIN, -oy - CULL_MARGIN, w - ox + CULL_MARGIN, h - oy + CULL_MARGIN * 4)
        start = time.perf_counter()
        scene = build_scene(self.world, self.orientation, self.camera.projection, view, self.mode)
        self.sort_ms = (time.perf_counter() - start) * 1000
        return scene

    def update(self, dt: float, pan: tuple[float, float]) -> None:
        self.time_s += dt
        vw, vh = self.orientation.view_size
        self.camera.pan(pan[0] * PAN_SPEED * dt, pan[1] * PAN_SPEED * dt, (vw, vh))
        if not self.paused:
            self.world.update(dt, self.rng)

    def draw(self, scene: Scene, mouse: tuple[int, int], fps: float) -> None:
        rel = self.camera.to_relative(*mouse)
        proj = self.camera.projection
        terrain = pick_terrain(self.world, self.orientation, proj, *rel)
        hit = pick_drawn(scene.order, proj, *rel)
        item, face = hit if hit is not None else (None, None)
        self.renderer.draw(self.world, self.camera, scene, terrain, item, face, self.selected, self.show_grid, self.time_s)
        stats = scene.stats
        sort_line = (
            f"sort: topological  {stats.items} items  {stats.edges} edges  {stats.cycles_broken} cycles"
            if stats is not None
            else f"sort: NAIVE (x+y key)  {len(scene.order)} items"
        )
        hover = "-"
        if item is not None:
            hover = f"{item.payload.kind.value} / {face.value}" if face is not None else item.payload.kind.value
        tile = f"{terrain.map_cell} level {terrain.level} {terrain.face.value}" if terrain else "-"
        self.renderer.hud([
            f"seed {self.seed}   view {self.orientation.turns * 90} deg   zoom {self.camera.zoom:.2f}   {fps:.0f} fps",
            f"{sort_line}   build {self.sort_ms:.1f} ms",
            f"tile under cursor: {tile}   topmost: {hover}",
            self.message or "LMB raise / select unit   RMB lower",
            "WASD pan  wheel zoom  Q/E rotate  N naive sort  G grid  Space pause  R new map",
        ])


def autopilot(app: App, frame: int) -> tuple[float, float]:
    """Deterministic exercise of every feature for headless runs."""
    w, h = app.surface.get_size()
    if frame % 60 == 30:
        app.rotate(1)
    if frame % 90 == 45:
        app.toggle_mode()
    if frame % 40 == 20:
        app.click((w // 2, h // 2), 1 if frame % 80 == 20 else 3, app.build())
    return (1.0 if (frame // 50) % 2 else -1.0, 0.4)


def run(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    pygame.init()
    try:
        surface = pygame.display.set_mode((args.width, args.height))
        pygame.display.set_caption("Isometric Renderer")
        app = App(args, surface)
        clock = pygame.time.Clock()
        frame = 0
        while args.frames == 0 or frame < args.frames:
            for event in pygame.event.get():
                if event.type == pygame.QUIT or (event.type == pygame.KEYDOWN and event.key == pygame.K_ESCAPE):
                    return 0
                if event.type == pygame.KEYDOWN:
                    if event.key == pygame.K_q:
                        app.rotate(-1)
                    elif event.key == pygame.K_e:
                        app.rotate(1)
                    elif event.key == pygame.K_n:
                        app.toggle_mode()
                    elif event.key == pygame.K_g:
                        app.show_grid = not app.show_grid
                    elif event.key == pygame.K_SPACE:
                        app.paused = not app.paused
                    elif event.key == pygame.K_r:
                        app.seed += 1
                        app.regenerate()
                elif event.type == pygame.MOUSEBUTTONDOWN and event.button in (1, 3):
                    app.click(event.pos, event.button, app.build())
                elif event.type == pygame.MOUSEWHEEL:
                    app.camera.zoom_at(ZOOM_STEP ** event.y, *pygame.mouse.get_pos())

            if args.frames:
                dt = HEADLESS_DT
                pan = autopilot(app, frame)
            else:
                dt = min(clock.tick(120) / 1000, MAX_DT)
                keys = pygame.key.get_pressed()
                pan = (
                    float((keys[pygame.K_d] or keys[pygame.K_RIGHT]) - (keys[pygame.K_a] or keys[pygame.K_LEFT])),
                    float((keys[pygame.K_s] or keys[pygame.K_DOWN]) - (keys[pygame.K_w] or keys[pygame.K_UP])),
                )
            app.update(dt, pan)
            scene = app.build()
            app.draw(scene, pygame.mouse.get_pos() if not args.frames else (args.width // 2, args.height // 2), clock.get_fps())
            pygame.display.flip()
            frame += 1
        return 0
    finally:
        pygame.quit()


def main() -> None:
    raise SystemExit(run())
