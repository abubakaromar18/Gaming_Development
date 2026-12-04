import { describe, expect, it } from "vitest";
import type { Dir } from "../src/core/direction";
import { DEFAULT_LAYOUT } from "../src/core/layout";
import { parseMaze } from "../src/core/maze";
import {
  aheadOfPac,
  chaseTarget,
  ghostTarget,
  GHOST_NAMES,
  inkyPivot,
  scatterCorner,
  type TargetContext,
} from "../src/core/targeting";

const maze = parseMaze(DEFAULT_LAYOUT);
const ctx = (over: Partial<TargetContext> = {}): TargetContext => ({
  pac: { x: 10, y: 10 },
  pacDir: "right",
  blinky: { x: 8, y: 14 },
  overflowBug: false,
  ...over,
});
const anywhere = { x: 0, y: 0 };

describe("Blinky", () => {
  it("targets Pac-Man's own tile", () => {
    expect(chaseTarget("blinky", anywhere, ctx(), maze)).toEqual({ x: 10, y: 10 });
  });
});

describe("Pinky", () => {
  it.each<[Dir, { x: number; y: number }]>([
    ["right", { x: 14, y: 10 }],
    ["left", { x: 6, y: 10 }],
    ["down", { x: 10, y: 14 }],
    ["up", { x: 10, y: 6 }],
  ])("targets 4 tiles ahead when Pac-Man faces %s", (pacDir, expected) => {
    expect(chaseTarget("pinky", anywhere, ctx({ pacDir }), maze)).toEqual(expected);
  });

  it("reproduces the arcade overflow bug: facing up also shifts 4 tiles left", () => {
    expect(chaseTarget("pinky", anywhere, ctx({ pacDir: "up", overflowBug: true }), maze)).toEqual({ x: 6, y: 6 });
  });

  it("is unaffected by the bug in the other three directions", () => {
    for (const pacDir of ["left", "down", "right"] as const) {
      expect(aheadOfPac(ctx({ pacDir, overflowBug: true }), 4)).toEqual(aheadOfPac(ctx({ pacDir }), 4));
    }
  });
});

describe("Inky", () => {
  it("doubles the vector from Blinky to the tile 2 ahead of Pac-Man", () => {
    // pivot = (12,10); Blinky (8,14) → pivot is (+4,-4); doubled lands on (16,6).
    expect(inkyPivot(ctx())).toEqual({ x: 12, y: 10 });
    expect(chaseTarget("inky", anywhere, ctx(), maze)).toEqual({ x: 16, y: 6 });
  });

  it("targets Pac-Man's pivot exactly when Blinky stands on it", () => {
    expect(chaseTarget("inky", anywhere, ctx({ blinky: { x: 12, y: 10 } }), maze)).toEqual({ x: 12, y: 10 });
  });

  it("uses the bugged pivot when Pac-Man faces up", () => {
    // pivot = (10-2, 10-2) = (8,8); Blinky (8,14) → (0,-6) doubled → (8,2).
    expect(chaseTarget("inky", anywhere, ctx({ pacDir: "up", overflowBug: true }), maze)).toEqual({ x: 8, y: 2 });
  });
});

describe("Clyde", () => {
  it("chases Pac-Man from 8 or more tiles away", () => {
    expect(chaseTarget("clyde", { x: 10, y: 18 }, ctx(), maze)).toEqual({ x: 10, y: 10 });
  });

  it("retreats to his corner when closer than 8 tiles", () => {
    // (10,18)→(10,10) is exactly 8; (15,16) is sqrt(61) ≈ 7.8.
    expect(chaseTarget("clyde", { x: 15, y: 16 }, ctx(), maze)).toEqual(scatterCorner("clyde", maze));
  });
});

describe("scatter", () => {
  it("gives each ghost a distinct corner outside the maze", () => {
    const corners = GHOST_NAMES.map((n) => scatterCorner(n, maze));
    expect(new Set(corners.map((c) => `${c.x},${c.y}`)).size).toBe(4);
    for (const c of corners) expect(c.y < 0 || c.y >= maze.height).toBe(true);
    expect(scatterCorner("blinky", maze).x).toBeGreaterThan(maze.width / 2);
    expect(scatterCorner("pinky", maze).x).toBeLessThan(maze.width / 2);
  });

  it("overrides personalities in scatter mode", () => {
    for (const name of GHOST_NAMES) {
      expect(ghostTarget(name, anywhere, "scatter", ctx(), maze)).toEqual(scatterCorner(name, maze));
    }
  });

  it("is ignored by Blinky in Cruise Elroy mode", () => {
    expect(ghostTarget("blinky", anywhere, "scatter", ctx(), maze, true)).toEqual({ x: 10, y: 10 });
    expect(ghostTarget("pinky", anywhere, "scatter", ctx(), maze, true)).toEqual(scatterCorner("pinky", maze));
  });
});
