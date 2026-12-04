/**
 * Grid-locked movement shared by Pac-Man and the ghosts.
 *
 * An actor is always on the segment between two tile centres: it stands on
 * `tile`, faces `dir`, and has covered `progress` (0..1) of the way to the
 * neighbouring tile. Decisions happen only at tile centres, which is what
 * keeps every actor perfectly aligned with the corridors.
 */
import { offset, opposite, VECTORS, type Dir, type Tile } from "./direction";
import { isOpen, wrapTile, type Maze } from "./maze";

export interface Motion {
  tile: Tile;
  dir: Dir;
  progress: number;
  /** False while parked at a tile centre (e.g. Pac-Man against a wall). */
  moving: boolean;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Called at each tile centre the actor reaches (and while parked). Return the
 * direction to leave in, which must be open, or null to stop here.
 */
export type CentreDecision = (motion: Motion) => Dir | null;

export function createMotion(tile: Tile, dir: Dir): Motion {
  return { tile, dir, progress: 0, moving: false };
}

/**
 * Move `distance` tiles along the grid, calling `decide` at every centre
 * crossed. Fast actors or long frames may cross several tiles in one call;
 * each centre still gets its own decision, so nothing is skipped.
 */
export function advance(motion: Motion, distance: number, maze: Maze, decide: CentreDecision): void {
  if (!(distance >= 0) || !Number.isFinite(distance)) {
    throw new RangeError(`distance must be a finite number >= 0, got ${distance}`);
  }
  let remaining = distance;
  while (remaining > 0) {
    if (!motion.moving) {
      const dir = decide(motion);
      if (dir === null || !isOpen(maze, offset(motion.tile, dir))) return;
      motion.dir = dir;
      motion.moving = true;
    }
    const toCentre = 1 - motion.progress;
    if (remaining < toCentre) {
      motion.progress += remaining;
      return;
    }
    remaining -= toCentre;
    motion.tile = wrapTile(maze, offset(motion.tile, motion.dir));
    motion.progress = 0;
    const next = decide(motion);
    if (next === null || !isOpen(maze, offset(motion.tile, next))) {
      motion.moving = false;
      return;
    }
    motion.dir = next;
  }
}

/** Turn around on the spot, keeping the exact position. */
export function reverse(motion: Motion, maze: Maze): void {
  if (motion.moving && motion.progress > 0) {
    motion.tile = wrapTile(maze, offset(motion.tile, motion.dir));
    motion.progress = 1 - motion.progress;
    motion.dir = opposite(motion.dir);
    return;
  }
  const back = opposite(motion.dir);
  motion.dir = back;
  motion.moving = isOpen(maze, offset(motion.tile, back));
}

/** Continuous position in tile units (may lie just outside the maze in a tunnel). */
export function positionOf(motion: Motion): Point {
  const v = VECTORS[motion.dir];
  return { x: motion.tile.x + v.x * motion.progress, y: motion.tile.y + v.y * motion.progress };
}

/** The tile the actor's centre is inside: used for eating dots and for targeting. */
export function occupiedTile(motion: Motion, maze: Maze): Tile {
  return motion.progress >= 0.5 ? wrapTile(maze, offset(motion.tile, motion.dir)) : motion.tile;
}

/** Distance between two points, taking the horizontal tunnel wrap into account. */
export function wrappedDistance(a: Point, b: Point, maze: Maze): number {
  const raw = Math.abs(a.x - b.x);
  const dx = Math.min(raw, maze.width - raw);
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}
