/**
 * Ghost data and the parts of ghost behaviour that don't depend on the rest
 * of the game: where each one lives in the house, how it moves in and out of
 * the house, and how fast it should be going right now.
 */
import type { Tile } from "./direction";
import type { LevelSpec } from "./levels";
import { positionOf, type Motion, type Point } from "./motion";
import type { Maze } from "./maze";
import type { GhostName } from "./targeting";

/**
 * waiting   inside the house, not yet released
 * exiting   gliding from the house slot out through the door
 * roaming   in the maze, chasing / scattering / frightened
 * eyes      eaten; racing back to the house
 * entering  eyes gliding down through the door to revive
 */
export type GhostState = "waiting" | "exiting" | "roaming" | "eyes" | "entering";

export interface Ghost {
  readonly name: GhostName;
  state: GhostState;
  frightened: boolean;
  motion: Motion;
  /** Distance (tiles) travelled along the house path while exiting/entering. */
  transit: number;
}

/** Inky waits on the left, Pinky in the middle, Clyde on the right. Blinky revives in the middle. */
export function homeSlot(name: GhostName, maze: Maze): Tile {
  const [left, centre, right] = maze.houseSlots;
  if (name === "inky") return left;
  if (name === "clyde") return right;
  return centre;
}

/** Slot → under the door → just outside the door. Entering walks it backwards. */
export function exitPath(name: GhostName, maze: Maze): Point[] {
  const slot = homeSlot(name, maze);
  return [slot, { x: maze.door.x, y: slot.y }, maze.houseExit];
}

export function pathLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  return total;
}

/** The point `distance` tiles along a polyline, clamped to its ends. */
export function pointAlong(points: readonly Point[], distance: number): Point {
  let left = Math.max(0, distance);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= len && len > 0) {
      const t = left / len;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= len;
  }
  return points[points.length - 1]!;
}

/** Where to draw a ghost, in tile units. */
export function ghostPosition(ghost: Ghost, maze: Maze): Point {
  switch (ghost.state) {
    case "waiting":
      return homeSlot(ghost.name, maze);
    case "exiting":
      return pointAlong(exitPath(ghost.name, maze), ghost.transit);
    case "entering":
      return pointAlong([...exitPath(ghost.name, maze)].reverse(), ghost.transit);
    case "roaming":
    case "eyes":
      return positionOf(ghost.motion);
  }
}

export interface SpeedContext {
  readonly spec: LevelSpec;
  readonly inTunnel: boolean;
  /** 0 = normal, 1 or 2 = Cruise Elroy stage (Blinky only). */
  readonly elroy: 0 | 1 | 2;
  readonly eyesSpeed: number;
}

/** Speed as a fraction of 100%. Order matters: eyes > tunnel > fright > Elroy > normal. */
export function ghostSpeed(ghost: Ghost, ctx: SpeedContext): number {
  if (ghost.state === "eyes") return ctx.eyesSpeed;
  if (ctx.inTunnel) return ctx.spec.ghostTunnelSpeed;
  if (ghost.frightened) return ctx.spec.ghostFrightSpeed;
  if (ghost.name === "blinky" && ctx.elroy === 2) return ctx.spec.elroy2Speed;
  if (ghost.name === "blinky" && ctx.elroy === 1) return ctx.spec.elroy1Speed;
  return ctx.spec.ghostSpeed;
}
