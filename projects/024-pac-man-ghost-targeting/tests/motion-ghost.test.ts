import { describe, expect, it } from "vitest";
import { offset, type Dir } from "../src/core/direction";
import { exitPath, ghostPosition, ghostSpeed, pathLength, pointAlong, type Ghost } from "../src/core/ghost";
import { DEFAULT_LAYOUT } from "../src/core/layout";
import { levelSpec } from "../src/core/levels";
import { isOpen, parseMaze } from "../src/core/maze";
import { advance, createMotion, occupiedTile, positionOf, reverse, wrappedDistance, type Motion } from "../src/core/motion";

const maze = parseMaze(DEFAULT_LAYOUT);
/** Keep going straight while possible. */
const straight = (m: Motion): Dir | null => (isOpen(maze, offset(m.tile, m.dir)) ? m.dir : null);

describe("advance", () => {
  it("moves along a corridor, crossing tile centres", () => {
    const m = createMotion({ x: 1, y: 1 }, "right");
    advance(m, 2.25, maze, straight);
    expect(m.tile).toEqual({ x: 3, y: 1 });
    expect(m.progress).toBeCloseTo(0.25);
    expect(positionOf(m).x).toBeCloseTo(3.25);
  });

  it("stops exactly at the centre of the last open tile", () => {
    const m = createMotion({ x: 1, y: 1 }, "right");
    advance(m, 50, maze, straight);
    expect(m.tile).toEqual({ x: 6, y: 1 });
    expect(m.progress).toBe(0);
    expect(m.moving).toBe(false);
  });

  it("asks for a decision at every centre it crosses", () => {
    const m = createMotion({ x: 1, y: 1 }, "right");
    const visited: string[] = [];
    advance(m, 3, maze, (mm) => {
      visited.push(`${mm.tile.x},${mm.tile.y}`);
      return straight(mm);
    });
    expect(visited).toEqual(["1,1", "2,1", "3,1", "4,1"]);
  });

  it("wraps through the side tunnel", () => {
    const m = createMotion({ x: 0, y: 13 }, "left");
    advance(m, 1.5, maze, straight);
    expect(m.tile).toEqual({ x: maze.width - 1, y: 13 });
    expect(m.progress).toBeCloseTo(0.5);
  });

  it("rejects negative distances", () => {
    expect(() => advance(createMotion({ x: 1, y: 1 }, "right"), -1, maze, straight)).toThrow(RangeError);
  });
});

describe("reverse", () => {
  it("turns around mid-tile without jumping", () => {
    const m = createMotion({ x: 1, y: 1 }, "right");
    advance(m, 0.3, maze, straight);
    const before = positionOf(m);
    reverse(m, maze);
    expect(m.dir).toBe("left");
    expect(m.tile).toEqual({ x: 2, y: 1 });
    expect(positionOf(m).x).toBeCloseTo(before.x);
  });
});

describe("occupiedTile and distance", () => {
  it("switches tile at the half-way point", () => {
    const m = createMotion({ x: 1, y: 1 }, "right");
    advance(m, 0.49, maze, straight);
    expect(occupiedTile(m, maze)).toEqual({ x: 1, y: 1 });
    advance(m, 0.02, maze, straight);
    expect(occupiedTile(m, maze)).toEqual({ x: 2, y: 1 });
  });

  it("measures distance the short way through the tunnel", () => {
    expect(wrappedDistance({ x: 0.2, y: 13 }, { x: maze.width - 0.2, y: 13 }, maze)).toBeCloseTo(0.4);
  });
});

describe("house paths", () => {
  it("interpolates along a polyline and clamps at the ends", () => {
    const path = [{ x: 0, y: 0 }, { x: 0, y: 2 }, { x: 3, y: 2 }];
    expect(pathLength(path)).toBe(5);
    expect(pointAlong(path, 1)).toEqual({ x: 0, y: 1 });
    expect(pointAlong(path, 3.5)).toEqual({ x: 1.5, y: 2 });
    expect(pointAlong(path, 99)).toEqual({ x: 3, y: 2 });
    expect(pointAlong(path, -1)).toEqual({ x: 0, y: 0 });
  });

  it("leads every ghost from its slot to the house exit", () => {
    const inky: Ghost = { name: "inky", state: "exiting", frightened: false, motion: createMotion(maze.houseExit, "left"), transit: 0 };
    expect(ghostPosition(inky, maze)).toEqual(maze.houseSlots[0]);
    inky.transit = pathLength(exitPath("inky", maze));
    expect(ghostPosition(inky, maze)).toEqual(maze.houseExit);
  });
});

describe("ghostSpeed", () => {
  const spec = levelSpec(1);
  const ghost = (over: Partial<Ghost> = {}): Ghost => ({
    name: "blinky",
    state: "roaming",
    frightened: false,
    motion: createMotion({ x: 1, y: 1 }, "left"),
    transit: 0,
    ...over,
  });
  const base = { spec, inTunnel: false, elroy: 0 as const, eyesSpeed: 1.6 };

  it("applies eyes > tunnel > fright > Elroy > normal", () => {
    expect(ghostSpeed(ghost(), base)).toBe(0.75);
    expect(ghostSpeed(ghost(), { ...base, elroy: 1 })).toBe(0.8);
    expect(ghostSpeed(ghost(), { ...base, elroy: 2 })).toBe(0.85);
    expect(ghostSpeed(ghost({ frightened: true }), { ...base, elroy: 2 })).toBe(0.5);
    expect(ghostSpeed(ghost({ frightened: true }), { ...base, inTunnel: true })).toBe(0.4);
    expect(ghostSpeed(ghost({ state: "eyes" }), { ...base, inTunnel: true })).toBe(1.6);
  });

  it("gives Elroy speed to Blinky only", () => {
    expect(ghostSpeed(ghost({ name: "pinky" }), { ...base, elroy: 2 })).toBe(0.75);
  });
});
