import { describe, expect, it } from "vitest";
import { distance, findPath, hex, hexKey, MinHeap, range, reachable, type Hex, type StepCost } from "../src/core";
import { worldFromArt } from "./helpers";

const open: StepCost = () => 1;

describe("MinHeap", () => {
  it("pops in priority order, ties in insertion order", () => {
    const heap = new MinHeap<string>();
    [["c", 3], ["a", 1], ["b1", 2], ["b2", 2], ["d", 4]].forEach(([v, p]) => heap.push(v as string, p as number));
    const out: string[] = [];
    while (heap.size > 0) out.push(heap.pop()!);
    expect(out).toEqual(["a", "b1", "b2", "c", "d"]);
    expect(heap.pop()).toBeUndefined();
    expect(() => heap.push("x", NaN)).toThrow(RangeError);
  });
});

describe("findPath", () => {
  it("on an open grid, the path length equals hex distance", () => {
    const a = hex(-4, 2);
    const b = hex(5, -3);
    const result = findPath(a, b, open)!;
    expect(result.cost).toBe(distance(a, b));
    expect(result.path).toHaveLength(distance(a, b) + 1);
    expect(result.path[0]).toEqual(a);
    expect(result.path.at(-1)).toEqual(b);
  });

  it("the heuristic keeps the search tight on open ground", () => {
    const result = findPath(hex(0, 0), hex(10, 0), open)!;
    // A straight shot should expand roughly the hexes on the path, not a whole disc of radius 10.
    expect(result.expanded).toBeLessThan(range(hex(0, 0), 10).length / 4);
  });

  it("walks around a wall", () => {
    const world = worldFromArt([
      ". . . . . . .",
      " . . . # . . .",
      "  . . . # . . .",
      "   . . . # . . .",
      "    . . . . . . .",
    ]);
    // (0,2) is on the left of the wall in row 2, (5,2) on the right; the wall forces a detour round the bottom.
    const result = findPath(hex(-1, 2), hex(5, 2), world.stepCost)!;
    expect(result).not.toBeNull();
    for (const h of result.path) expect(world.terrainAt(h)).not.toBe("mountain");
    expect(result.cost).toBeGreaterThan(distance(hex(-1, 2), hex(5, 2)));
  });

  it("prefers cheap terrain over a shorter expensive route", () => {
    const world = worldFromArt([
      ". . . . .",
      " . h h h .",
      "  . . . . .",
    ]);
    // Straight across row 1 costs 3 × 3 + 1 = 10; going via row 0 or row 2 costs 5.
    const result = findPath(hex(0, 1), hex(4, 1), world.stepCost)!;
    expect(result.cost).toBe(5);
    expect(result.path.some((h) => world.terrainAt(h) === "hills")).toBe(false);
  });

  it("returns null for unreachable goals and when the expansion limit runs out", () => {
    const world = worldFromArt([". ~ .", " . ~ ."]);
    expect(findPath(hex(0, 0), hex(2, 0), world.stepCost)).toBeNull();
    expect(findPath(hex(0, 0), hex(50, 0), open, { maxExpansions: 10 })).toBeNull();
  });

  it("rejects negative step costs", () => {
    expect(() => findPath(hex(0, 0), hex(2, 0), () => -1)).toThrow(RangeError);
  });

  it("is deterministic", () => {
    const run = () => findPath(hex(0, 0), hex(4, -2), open)!.path.map(hexKey);
    expect(run()).toEqual(run());
  });
});

describe("reachable", () => {
  it("with uniform cost, is exactly the range", () => {
    const area = reachable(hex(0, 0), 3, (_f, to: Hex) => (distance(to, hex(0, 0)) <= 10 ? 1 : Infinity));
    expect(new Set(area.keys())).toEqual(new Set(range(hex(0, 0), 3).map(hexKey)));
    expect(area.get(hexKey(hex(3, 0)))).toBe(3);
  });

  it("costly terrain shrinks the reachable area, and walls stop it", () => {
    const world = worldFromArt([
      ". . . . . .",
      " . f f # . .",
    ]);
    const area = reachable(hex(0, 0), 3, world.stepCost);
    expect(area.get(hexKey(hex(0, 1)))).toBe(1);
    expect(area.get(hexKey(hex(1, 1)))).toBe(3); // one grass step, then forest costs 2
    expect(area.has(hexKey(hex(2, 1)))).toBe(false); // forest again: 2 + 2 is over budget
    expect(area.has(hexKey(hex(3, 1)))).toBe(false); // the mountain
    expect(area.get(hexKey(hex(3, 0)))).toBe(3);
    expect(area.has(hexKey(hex(4, 0)))).toBe(false); // out of budget
  });

  it("rejects bad budgets", () => {
    expect(() => reachable(hex(0, 0), -1, open)).toThrow(RangeError);
    expect(() => reachable(hex(0, 0), Infinity, open)).toThrow(RangeError);
  });
});
