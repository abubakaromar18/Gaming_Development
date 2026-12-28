import { describe, expect, it } from "vitest";
import { distance, hex, hexKey, intersectRanges, range, rangeCount, ring, spiral, type Hex } from "../src/core";

const keys = (hs: readonly Hex[]) => new Set(hs.map(hexKey));

describe("ring", () => {
  it("has 6N hexes, all exactly N away, with no duplicates", () => {
    const c = hex(2, -3);
    for (let n = 1; n <= 6; n++) {
      const hs = ring(c, n);
      expect(hs).toHaveLength(6 * n);
      expect(keys(hs).size).toBe(6 * n);
      for (const h of hs) expect(distance(h, c)).toBe(n);
    }
  });

  it("walks as a closed loop of adjacent hexes", () => {
    const hs = ring(hex(0, 0), 4);
    for (let i = 0; i < hs.length; i++) expect(distance(hs[i]!, hs[(i + 1) % hs.length]!)).toBe(1);
  });

  it("radius 0 is the centre; negative or fractional radii are rejected", () => {
    expect(ring(hex(1, 1), 0)).toEqual([hex(1, 1)]);
    expect(() => ring(hex(0, 0), -1)).toThrow(RangeError);
    expect(() => range(hex(0, 0), 1.5)).toThrow(RangeError);
  });
});

describe("range and spiral", () => {
  it("range has 3N(N + 1) + 1 hexes, matching a brute-force distance scan", () => {
    const c = hex(-1, 2);
    for (let n = 0; n <= 5; n++) {
      const hs = range(c, n);
      expect(hs).toHaveLength(rangeCount(n));
      const brute: Hex[] = [];
      for (let q = -10; q <= 10; q++) for (let r = -10; r <= 10; r++) if (distance(hex(q, r), c) <= n) brute.push(hex(q, r));
      expect(keys(hs)).toEqual(keys(brute));
    }
  });

  it("spiral covers the same hexes as range, nearest first", () => {
    const c = hex(3, 3);
    const hs = spiral(c, 4);
    expect(keys(hs)).toEqual(keys(range(c, 4)));
    for (let i = 1; i < hs.length; i++) expect(distance(hs[i]!, c)).toBeGreaterThanOrEqual(distance(hs[i - 1]!, c));
  });

  it("intersectRanges equals filtering one range by the other", () => {
    const a = hex(0, 0);
    const b = hex(4, -2);
    const expected = range(a, 3).filter((h) => distance(h, b) <= 2);
    expect(keys(intersectRanges(a, 3, b, 2))).toEqual(keys(expected));
    expect(intersectRanges(a, 1, hex(10, 0), 1)).toEqual([]);
  });
});
