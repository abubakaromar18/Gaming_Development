import { describe, expect, it } from "vitest";
import { cubeRound, distance, hex, hexLine, ORIGIN, sOf } from "../src/core";
import { randomHexes } from "./helpers";

describe("cubeRound", () => {
  it("snaps points near a centre to that hex", () => {
    expect(cubeRound({ q: 2.1, r: -0.9 })).toEqual(hex(2, -1));
    expect(cubeRound({ q: -0.2, r: 0.1 })).toEqual(ORIGIN);
  });

  it("always returns a valid hex even when per-axis rounding would not", () => {
    // q and r both round up here, which would break q + r + s = 0 without the fix-up.
    const h = cubeRound({ q: 0.6, r: 0.6 });
    expect(h.q + h.r + sOf(h)).toBe(0);
    expect(distance(h, hex(1, 0)) <= 1).toBe(true);
  });
});

describe("hexLine", () => {
  it("is a single hex when start equals end", () => {
    expect(hexLine(hex(4, 4), hex(4, 4))).toEqual([hex(4, 4)]);
  });

  it("follows a straight axis exactly", () => {
    expect(hexLine(ORIGIN, hex(3, 0))).toEqual([hex(0, 0), hex(1, 0), hex(2, 0), hex(3, 0)]);
  });

  it("has distance + 1 hexes, each adjacent to the last, from start to end", () => {
    const hs = randomHexes(80, 12);
    for (let i = 0; i + 1 < hs.length; i += 2) {
      const [a, b] = [hs[i]!, hs[i + 1]!];
      const line = hexLine(a, b);
      expect(line).toHaveLength(distance(a, b) + 1);
      expect(line[0]).toEqual(a);
      expect(line.at(-1)).toEqual(b);
      for (let k = 1; k < line.length; k++) expect(distance(line[k - 1]!, line[k]!)).toBe(1);
    }
  });

  it("breaks edge ties to opposite sides with opposite nudges", () => {
    // From the origin to (1, -2) the midpoint lies exactly on the edge between (1, -1) and (0, -1).
    expect(hexLine(ORIGIN, hex(1, -2), 1)[1]).toEqual(hex(1, -1));
    expect(hexLine(ORIGIN, hex(1, -2), -1)[1]).toEqual(hex(0, -1));
  });
});
