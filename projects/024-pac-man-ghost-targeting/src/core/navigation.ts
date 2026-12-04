/**
 * How a ghost turns at a tile.
 *
 * The arcade rule is deliberately simple and cheap:
 *   1. Never reverse (except when the game forces it on a mode change).
 *   2. Of the remaining open exits, take the one whose next tile is closest
 *      (straight-line) to the target.
 *   3. Break ties in the order up, left, down, right.
 *   4. On "no-up" tiles, roaming ghosts may not choose up.
 *
 * This is not shortest-path search, and that is the point: greedy steering
 * makes ghosts beatable and readable, and players learn to exploit it.
 */
import { DIRS, distanceSq, offset, opposite, type Dir, type Tile } from "./direction";
import { isNoUp, isOpen, type Maze } from "./maze";
import type { Rng } from "./rng";

/** Exits a ghost may take from `tile` while heading `heading` (never the reverse). */
export function legalExits(maze: Maze, tile: Tile, heading: Dir, respectNoUp: boolean): Dir[] {
  return DIRS.filter((d) => {
    if (d === opposite(heading)) return false;
    if (respectNoUp && d === "up" && isNoUp(maze, tile)) return false;
    return isOpen(maze, offset(tile, d));
  });
}

export interface SteerOptions {
  /** Roaming ghosts obey no-up tiles; eyes returning home do not. */
  readonly respectNoUp: boolean;
}

export function steerToward(maze: Maze, tile: Tile, heading: Dir, target: Tile, opts: SteerOptions): Dir {
  const exits = legalExits(maze, tile, heading, opts.respectNoUp);
  let best: Dir | undefined;
  let bestDist = Infinity;
  for (const d of exits) {
    const dist = distanceSq(offset(tile, d), target);
    // Strict "<" keeps the earlier direction on ties, giving DIRS priority.
    if (dist < bestDist) {
      best = d;
      bestDist = dist;
    }
  }
  // Only a dead end leaves no legal exit; turning around is the only move.
  return best ?? opposite(heading);
}

/**
 * Frightened ghosts ignore targets. The arcade picks a pseudo-random
 * direction and, if it is blocked, tries the next one in up/left/down/right
 * order. Same here, with the RNG injected so tests are reproducible.
 */
export function wander(maze: Maze, tile: Tile, heading: Dir, rng: Rng): Dir {
  const exits = new Set(legalExits(maze, tile, heading, false));
  const start = Math.floor(rng() * DIRS.length);
  for (let i = 0; i < DIRS.length; i++) {
    const d = DIRS[(start + i) % DIRS.length]!;
    if (exits.has(d)) return d;
  }
  return opposite(heading);
}
