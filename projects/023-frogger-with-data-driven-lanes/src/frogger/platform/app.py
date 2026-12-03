"""pygame shell: window, input, main loop, CLI.

This is the only module that reads the wall clock (via ``pygame.time.Clock``)
or the keyboard. It turns them into ``dt`` and ``Hop`` values for the core.
"""
from __future__ import annotations

import argparse
import random
import sys

import pygame

from ..core import Game, Hop, LevelDataError, Phase, load_level_data
from .renderer import Renderer

MAX_DT = 1 / 20      # clamp long frames (window drag, breakpoint) so nothing tunnels
HEADLESS_DT = 1 / 60

HOP_KEYS = {
    pygame.K_UP: Hop.UP, pygame.K_w: Hop.UP,
    pygame.K_DOWN: Hop.DOWN, pygame.K_s: Hop.DOWN,
    pygame.K_LEFT: Hop.LEFT, pygame.K_a: Hop.LEFT,
    pygame.K_RIGHT: Hop.RIGHT, pygame.K_d: Hop.RIGHT,
}
# Autopilot hop odds for headless runs: mostly forward, so it reaches the river.
AUTOPILOT_HOPS = (Hop.UP,) * 5 + (Hop.LEFT, Hop.RIGHT, Hop.DOWN)


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="frogger", description="Frogger with data-driven lanes")
    p.add_argument("--seed", type=int, default=23, help="traffic and dive-phase seed")
    p.add_argument("--level", type=int, default=1, help="starting level on the difficulty curve")
    p.add_argument("--level-file", help="JSON level definition (default: bundled classic.json)")
    p.add_argument("--cell", type=int, default=48, help="pixels per grid cell")
    p.add_argument(
        "--frames",
        type=int,
        default=0,
        help="run N frames at a fixed 1/60 s with a seeded autopilot, then exit (headless smoke test)",
    )
    args = p.parse_args(argv)
    if args.level < 1:
        p.error("--level must be >= 1")
    if args.cell < 16:
        p.error("--cell must be >= 16")
    if args.frames < 0:
        p.error("--frames must be >= 0")
    return args


def autopilot_hop(rng: random.Random, frame: int) -> Hop | None:
    """A deterministic, not-very-careful frog: one hop every 15 frames."""
    return rng.choice(AUTOPILOT_HOPS) if frame % 15 == 0 else None


def run(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        data = load_level_data(args.level_file)
    except LevelDataError as exc:
        print(f"frogger: bad level data: {exc}", file=sys.stderr)
        return 2

    def new_game() -> Game:
        return Game(data, random.Random(args.seed), start_level=args.level)

    pygame.init()
    try:
        screen = pygame.display.set_mode((data.width * args.cell, (data.rows + 1) * args.cell))
        pygame.display.set_caption(f"Frogger - {data.name}")
        renderer = Renderer(screen, args.cell)
        clock = pygame.time.Clock()
        game = new_game()
        pilot = random.Random(args.seed)
        frame = 0

        while args.frames == 0 or frame < args.frames:
            hop = None
            for event in pygame.event.get():
                if event.type == pygame.QUIT or (event.type == pygame.KEYDOWN and event.key == pygame.K_ESCAPE):
                    return 0
                if event.type == pygame.KEYDOWN:
                    if event.key in HOP_KEYS:
                        hop = HOP_KEYS[event.key]
                    elif event.key == pygame.K_r:
                        game = new_game()

            if args.frames:
                dt = HEADLESS_DT
                hop = autopilot_hop(pilot, frame)
                if game.phase is Phase.GAME_OVER:
                    game = new_game()
            else:
                dt = min(clock.tick(60) / 1000.0, MAX_DT)

            game.update(dt, hop)
            renderer.draw(game)
            pygame.display.flip()
            frame += 1
        return 0
    finally:
        pygame.quit()


def main() -> None:
    sys.exit(run())
