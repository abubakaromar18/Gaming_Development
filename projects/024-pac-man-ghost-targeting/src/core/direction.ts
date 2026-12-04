/**
 * Grid directions and tile math.
 *
 * Tiles use screen coordinates: x grows to the right, y grows downward, so
 * "up" is y - 1. The order of DIRS is not arbitrary: it is the arcade's
 * tie-break priority when two exits are equally close to a ghost's target.
 */
export type Dir = "up" | "left" | "down" | "right";

export interface Tile {
  readonly x: number;
  readonly y: number;
}

/** Tie-break priority used by the original game: up, left, down, right. */
export const DIRS: readonly Dir[] = ["up", "left", "down", "right"];

export const VECTORS: Readonly<Record<Dir, Tile>> = {
  up: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  down: { x: 0, y: 1 },
  right: { x: 1, y: 0 },
};

const OPPOSITES: Readonly<Record<Dir, Dir>> = { up: "down", down: "up", left: "right", right: "left" };

export function opposite(dir: Dir): Dir {
  return OPPOSITES[dir];
}

/** The tile `n` steps from `tile` in `dir`. No wrapping: targets may lie outside the maze. */
export function offset(tile: Tile, dir: Dir, n = 1): Tile {
  const v = VECTORS[dir];
  return { x: tile.x + v.x * n, y: tile.y + v.y * n };
}

/**
 * Squared Euclidean distance. The arcade compares squared distances, which
 * avoids a square root and gives exactly the same ordering.
 */
export function distanceSq(a: Tile, b: Tile): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function sameTile(a: Tile, b: Tile): boolean {
  return a.x === b.x && a.y === b.y;
}
