/**
 * The four ghost personalities.
 *
 * Ghosts never path-find. Each one picks a single *target tile* and, at every
 * tile, greedily steps toward it (see navigation.ts). The personalities come
 * entirely from how each ghost chooses its target:
 *
 *   Blinky (red)    Pac-Man's tile. A relentless pursuer.
 *   Pinky  (pink)   4 tiles ahead of Pac-Man. Ambushes from the front.
 *   Inky   (cyan)   Take the tile 2 ahead of Pac-Man, draw a vector from
 *                   Blinky to it, and double it. Flanks in tandem with Blinky.
 *   Clyde  (orange) Pac-Man's tile when 8+ tiles away; his scatter corner
 *                   when closer. Charges in, then loses his nerve.
 *
 * In scatter mode every ghost targets a fixed corner outside the maze, which
 * makes it circle the block of walls nearest that corner.
 */
import { distanceSq, offset, type Dir, type Tile } from "./direction";
import type { Maze } from "./maze";
import type { GhostMode } from "./schedule";

export type GhostName = "blinky" | "pinky" | "inky" | "clyde";
export const GHOST_NAMES: readonly GhostName[] = ["blinky", "pinky", "inky", "clyde"];

export interface TargetContext {
  readonly pac: Tile;
  readonly pacDir: Dir;
  readonly blinky: Tile;
  /**
   * Reproduce the arcade's overflow bug: when Pac-Man faces up, "N tiles
   * ahead" is also N tiles to the left. It is part of how the ghosts feel.
   */
  readonly overflowBug: boolean;
}

/** Scatter targets: just outside each corner, so the ghost loops forever. */
export function scatterCorner(name: GhostName, maze: Maze): Tile {
  switch (name) {
    case "blinky":
      return { x: maze.width - 3, y: -3 };
    case "pinky":
      return { x: 2, y: -3 };
    case "inky":
      return { x: maze.width - 1, y: maze.height };
    case "clyde":
      return { x: 0, y: maze.height };
  }
}

/** The tile `n` ahead of Pac-Man, optionally with the arcade's up-facing bug. */
export function aheadOfPac(ctx: TargetContext, n: number): Tile {
  const ahead = offset(ctx.pac, ctx.pacDir, n);
  return ctx.overflowBug && ctx.pacDir === "up" ? offset(ahead, "left", n) : ahead;
}

/** Inky's pivot: the tile his vector from Blinky passes through. */
export function inkyPivot(ctx: TargetContext): Tile {
  return aheadOfPac(ctx, 2);
}

/** Clyde backs off inside this radius (8 tiles; compared squared). */
export const CLYDE_SHY_DISTANCE_SQ = 64;

export function chaseTarget(name: GhostName, self: Tile, ctx: TargetContext, maze: Maze): Tile {
  switch (name) {
    case "blinky":
      return ctx.pac;
    case "pinky":
      return aheadOfPac(ctx, 4);
    case "inky": {
      const pivot = inkyPivot(ctx);
      return { x: 2 * pivot.x - ctx.blinky.x, y: 2 * pivot.y - ctx.blinky.y };
    }
    case "clyde":
      return distanceSq(self, ctx.pac) >= CLYDE_SHY_DISTANCE_SQ ? ctx.pac : scatterCorner("clyde", maze);
  }
}

/**
 * The target for a roaming, non-frightened ghost. `elroy` is true when
 * Blinky is in Cruise Elroy mode, in which he ignores scatter and keeps chasing.
 */
export function ghostTarget(
  name: GhostName,
  self: Tile,
  mode: GhostMode,
  ctx: TargetContext,
  maze: Maze,
  elroy = false,
): Tile {
  if (mode === "chase" || (name === "blinky" && elroy)) return chaseTarget(name, self, ctx, maze);
  return scatterCorner(name, maze);
}
