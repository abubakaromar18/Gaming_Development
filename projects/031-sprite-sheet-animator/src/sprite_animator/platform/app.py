"""pygame shell: window, keyboard, main loop, and CLI.

This is the only module that reads the wall clock (``pygame.time.Clock``) or
the keyboard. It converts them into ``dt`` and ``Animator.play`` calls.
"""
from __future__ import annotations

import argparse
import random
import sys
from pathlib import Path

import pygame

from ..core import AnimationDataError, Animator, load_library
from .art import build_sheet
from .renderer import HEIGHT, WIDTH, EventFeed, Renderer

MAX_DT = 1 / 15      # clamp long frames; the animator would cope, but the demo reads better
HEADLESS_DT = 1 / 60
SPEED_STEP = 0.25
AUTOPILOT_PERIOD = 40  # frames between autopilot clip changes
CLIP_KEYS = (pygame.K_1, pygame.K_2, pygame.K_3, pygame.K_4, pygame.K_5, pygame.K_6,
             pygame.K_7, pygame.K_8, pygame.K_9)


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="sprite-animator", description="Clip-based sprite sheet animator")
    p.add_argument("--clips", help="animation JSON (default: bundled hero.json)")
    p.add_argument("--speed", type=float, default=1.0, help="initial playback speed (0-4)")
    p.add_argument("--seed", type=int, default=31, help="seed for the headless autopilot")
    p.add_argument("--frames", type=int, default=0,
                   help="run N frames at a fixed 1/60 s with an autopilot, then exit (headless smoke test)")
    p.add_argument("--export-sheet", metavar="PNG", help="write the generated sprite sheet to PNG and exit")
    args = p.parse_args(argv)
    if not 0 <= args.speed <= 4:
        p.error("--speed must be between 0 and 4")
    if args.frames < 0:
        p.error("--frames must be >= 0")
    return args


def autopilot_clip(rng: random.Random, names: list[str], frame: int) -> str | None:
    """Deterministic demo driver: switch to a random clip every AUTOPILOT_PERIOD frames."""
    return rng.choice(names) if frame % AUTOPILOT_PERIOD == 0 else None


def run(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        library = load_library(args.clips)
    except AnimationDataError as exc:
        print(f"sprite-animator: bad animation data: {exc}", file=sys.stderr)
        return 2

    names = list(library.clips)
    hint = ("  ".join(f"{i + 1}:{n}" for i, n in enumerate(names[: len(CLIP_KEYS)]))
            + "   space pause  +/- speed  R restart  esc quit")

    pygame.init()
    try:
        sheet = build_sheet(library.sheet)
        if args.export_sheet:
            pygame.image.save(sheet, args.export_sheet)
            print(f"wrote {Path(args.export_sheet).resolve()}")
            return 0

        screen = pygame.display.set_mode((WIDTH, HEIGHT))
        pygame.display.set_caption("Sprite Sheet Animator")
        renderer = Renderer(screen, sheet, library.sheet)
        clock = pygame.time.Clock()
        animator = Animator(library.clips, speed=args.speed)
        feed = EventFeed()
        feed.push(animator.play(library.default))
        pilot = random.Random(args.seed)
        frame = 0

        while args.frames == 0 or frame < args.frames:
            for event in pygame.event.get():
                if event.type == pygame.QUIT:
                    return 0
                if event.type != pygame.KEYDOWN:
                    continue
                if event.key == pygame.K_ESCAPE:
                    return 0
                if event.key in CLIP_KEYS[: len(names)]:
                    feed.push(animator.play(names[CLIP_KEYS.index(event.key)]))
                elif event.key == pygame.K_r:
                    feed.push(animator.play(animator.clip.name, restart=True))
                elif event.key == pygame.K_SPACE:
                    if animator.paused:
                        animator.resume()
                    else:
                        animator.pause()
                elif event.key in (pygame.K_PLUS, pygame.K_EQUALS, pygame.K_KP_PLUS):
                    animator.speed = min(4.0, animator.speed + SPEED_STEP)
                elif event.key in (pygame.K_MINUS, pygame.K_KP_MINUS):
                    animator.speed = max(0.0, animator.speed - SPEED_STEP)

            if args.frames:
                dt = HEADLESS_DT
                choice = autopilot_clip(pilot, names, frame)
                if choice is not None:
                    feed.push(animator.play(choice))
            else:
                dt = min(clock.tick(60) / 1000.0, MAX_DT)

            feed.push(animator.update(dt))
            feed.update(dt)
            renderer.draw(animator, feed, hint)
            pygame.display.flip()
            frame += 1
        return 0
    finally:
        pygame.quit()


def main() -> None:
    sys.exit(run())
