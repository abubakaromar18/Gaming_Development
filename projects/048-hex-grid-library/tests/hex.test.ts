import { describe, expect, it } from "vitest";
import {
  add,
  DIAGONALS,
  DIRECTIONS,
  distance,
  fromCube,
  hex,
  hexKey,
  length,
  neighbor,
  neighbors,
  ORIGIN,
  parseHexKey,
  reflect,
  rotateAround,
  rotateLeft,
  rotateRight,
  sOf,
  subtract,
} from "../src/core";
import { randomHexes } from "./helpers";

describe("hex coordinates", () => {
  it("keeps the cube constraint q + r + s = 0", () => {
    for (const h of randomHexes(50, 20)) expect(h.q + h.r + sOf(h)).toBe(0);
  });

  it("rejects non-integer and invalid cube coordinates", () => {
    expect(() => hex(0.5, 1)).toThrow(RangeError);
    expect(() => fromCube(1, 1, 1)).toThrow(RangeError);
    expect(fromCube(1, -3, 2)).toEqual(hex(1, -3));
  });

  it("normalises negative zero so keys are stable", () => {
    expect(hexKey(hex(-0, 0))).toBe("0,0");
    expect(subtract(hex(2, 3), hex(2, 3))).toEqual(ORIGIN);
  });

  it("round-trips keys", () => {
    for (const h of randomHexes(30, 50)) expect(parseHexKey(hexKey(h))).toEqual(h);
    expect(() => parseHexKey("1;2")).toThrow(RangeError);
  });
});

describe("neighbours and distance", () => {
  it("has six neighbours, all at distance 1, and diagonals at distance 2", () => {
    const c = hex(3, -2);
    expect(neighbors(c)).toHaveLength(6);
    for (const n of neighbors(c)) expect(distance(c, n)).toBe(1);
    for (const d of DIAGONALS) expect(length(d)).toBe(2);
  });

  it("wraps direction indices", () => {
    expect(neighbor(ORIGIN, 6)).toEqual(neighbor(ORIGIN, 0));
    expect(neighbor(ORIGIN, -1)).toEqual(neighbor(ORIGIN, 5));
  });

  it("opposite directions cancel out", () => {
    for (let d = 0; d < 3; d++) expect(add(DIRECTIONS[d]!, DIRECTIONS[d + 3]!)).toEqual(ORIGIN);
  });

  it("computes known distances", () => {
    expect(distance(ORIGIN, hex(3, 0))).toBe(3);
    expect(distance(ORIGIN, hex(2, -5))).toBe(5);
    expect(distance(hex(-2, 1), hex(1, 1))).toBe(3);
  });

  it("is a metric: symmetric and obeys the triangle inequality", () => {
    const hs = randomHexes(60, 15);
    for (let i = 0; i + 2 < hs.length; i += 3) {
      const [a, b, c] = [hs[i]!, hs[i + 1]!, hs[i + 2]!];
      expect(distance(a, b)).toBe(distance(b, a));
      expect(distance(a, c)).toBeLessThanOrEqual(distance(a, b) + distance(b, c));
    }
  });
});

describe("rotation and reflection", () => {
  it("rotating right steps through the directions clockwise", () => {
    expect(rotateRight(DIRECTIONS[0]!)).toEqual(DIRECTIONS[5]);
    expect(rotateLeft(DIRECTIONS[0]!)).toEqual(DIRECTIONS[1]);
  });

  it("six rotations return to the start, and left undoes right", () => {
    for (const h of randomHexes(20, 10)) {
      let v = h;
      for (let i = 0; i < 6; i++) v = rotateRight(v);
      expect(v).toEqual(h);
      expect(rotateLeft(rotateRight(h))).toEqual(h);
    }
  });

  it("preserves distance to the rotation centre", () => {
    const center = hex(2, -1);
    for (const h of randomHexes(20, 10)) {
      for (let steps = -3; steps <= 3; steps++) {
        expect(distance(rotateAround(h, center, steps), center)).toBe(distance(h, center));
      }
    }
    expect(rotateAround(hex(3, -1), center, 0)).toEqual(hex(3, -1));
  });

  it("reflection keeps the fixed axis and is its own inverse", () => {
    const h = hex(3, -1);
    expect(reflect(h, "q").q).toBe(3);
    expect(reflect(h, "r").r).toBe(-1);
    expect(sOf(reflect(h, "s"))).toBe(sOf(h));
    for (const axis of ["q", "r", "s"] as const) expect(reflect(reflect(h, axis), axis)).toEqual(h);
  });
});
