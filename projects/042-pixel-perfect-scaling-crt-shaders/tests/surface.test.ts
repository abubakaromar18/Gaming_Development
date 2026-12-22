import { describe, expect, it } from "vitest";
import { IndexedSurface, bayer4, swapTable } from "../src/core";

const rows = (s: IndexedSurface) =>
  Array.from({ length: s.height }, (_, y) => Array.from({ length: s.width }, (_, x) => s.get(x, y)).join(""));

describe("IndexedSurface", () => {
  it("builds sprites from text rows", () => {
    const s = IndexedSurface.fromRows([".a", "bb"], { a: 3, b: 7 });
    expect(rows(s)).toEqual(["03", "77"]);
  });

  it("rejects ragged rows and unknown characters", () => {
    expect(() => IndexedSurface.fromRows(["ab", "a"], { a: 1, b: 2 })).toThrow(/row 1/);
    expect(() => IndexedSurface.fromRows(["x"], {})).toThrow(/"x"/);
  });

  it("clips rectangles and circles to the surface", () => {
    const s = new IndexedSurface(4, 3);
    s.fillRect(-2, -1, 4, 3, 5);
    expect(rows(s)).toEqual(["5500", "5500", "0000"]);
    s.fillCircle(10, 10, 3, 1);
    expect(rows(s)).toEqual(["5500", "5500", "0000"]);
  });

  it("draws symmetric discs", () => {
    const s = new IndexedSurface(7, 7);
    s.fillCircle(3, 3, 2, 1);
    expect(rows(s)).toEqual(["0000000", "0011100", "0111110", "0111110", "0111110", "0011100", "0000000"]);
  });

  it("blits with transparency, flips and a swap table", () => {
    const sprite = IndexedSurface.fromRows(["ab.", "..b"], { a: 1, b: 2 });
    const s = new IndexedSurface(4, 2);
    s.clear(9);
    s.blit(sprite, 1, 0, { flipX: true, swap: swapTable([[2, 4]]) });
    expect(rows(s)).toEqual(["9941", "9499"]);
  });

  it("flips vertically and clips at every edge", () => {
    const sprite = IndexedSurface.fromRows(["ab", "cd"], { a: 1, b: 2, c: 3, d: 4 });
    const s = new IndexedSurface(2, 2);
    s.blit(sprite, -1, 1, { flipY: true });
    expect(rows(s)).toEqual(["00", "40"]);
  });

  it("swaps never turn the transparent index into holes", () => {
    const sprite = IndexedSurface.fromRows(["a."], { a: 1 });
    const s = new IndexedSurface(2, 1);
    s.clear(6);
    s.blit(sprite, 0, 0, { swap: swapTable([[0, 8]]) });
    expect(rows(s)).toEqual(["16"]);
  });

  it("rejects out-of-range indices instead of wrapping them", () => {
    const s = new IndexedSurface(2, 2);
    expect(() => s.set(0, 0, 256)).toThrow(RangeError);
    expect(() => s.clear(-1)).toThrow(RangeError);
    expect(() => s.get(2, 0)).toThrow(RangeError);
  });
});

describe("bayer4", () => {
  it("uses each of the 16 thresholds once per 4×4 tile, and tiles", () => {
    const seen = new Set<number>();
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) seen.add(bayer4(x, y));
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i / 16));
    expect(bayer4(5, 9)).toBe(bayer4(1, 1));
  });

  it("covers the expected share of pixels for a given level", () => {
    let on = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (0.25 > bayer4(x, y)) on++;
    expect(on).toBe(4);
  });
});
