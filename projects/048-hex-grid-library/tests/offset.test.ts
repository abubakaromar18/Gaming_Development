import { describe, expect, it } from "vitest";
import { doubledToHex, hex, hexToDoubled, hexToOffset, OFFSET_KINDS, offsetToHex } from "../src/core";
import { randomHexes } from "./helpers";

describe("offset coordinates", () => {
  it("round-trips every kind, including negative rows and columns", () => {
    for (const kind of OFFSET_KINDS) {
      for (const h of randomHexes(60, 9)) expect(offsetToHex(hexToOffset(h, kind), kind)).toEqual(h);
    }
  });

  it("matches the shove direction of each kind", () => {
    // In odd-r, row 1 is shoved right: (col 0, row 1) sits down-right of (0, 0), which is axial (0, 1).
    expect(offsetToHex({ col: 0, row: 1 }, "odd-r")).toEqual(hex(0, 1));
    // In even-r, row 1 is not shoved: (col 0, row 1) sits down-left, which is axial (-1, 1).
    expect(offsetToHex({ col: 0, row: 1 }, "even-r")).toEqual(hex(-1, 1));
    expect(offsetToHex({ col: 1, row: 0 }, "odd-q")).toEqual(hex(1, 0));
    expect(offsetToHex({ col: 1, row: 0 }, "even-q")).toEqual(hex(1, -1));
  });

  it("rejects non-integer offsets", () => {
    expect(() => offsetToHex({ col: 0.5, row: 0 }, "odd-r")).toThrow(RangeError);
  });
});

describe("doubled coordinates", () => {
  it("round-trips and keeps col + row even", () => {
    for (const kind of ["width", "height"] as const) {
      for (const h of randomHexes(40, 9)) {
        const d = hexToDoubled(h, kind);
        expect(Math.abs(d.col + d.row) % 2).toBe(0);
        expect(doubledToHex(d, kind)).toEqual(h);
      }
    }
  });

  it("rejects coordinates off the doubled lattice", () => {
    expect(() => doubledToHex({ col: 1, row: 0 }, "width")).toThrow(RangeError);
  });
});
