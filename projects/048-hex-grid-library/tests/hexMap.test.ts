import { describe, expect, it } from "vitest";
import {
  distance,
  hex,
  hexagonShape,
  hexKey,
  HexMap,
  hexToOffset,
  parallelogramShape,
  rangeCount,
  rectangleShape,
  triangleShape,
} from "../src/core";

describe("HexMap", () => {
  it("stores, reads and deletes values by hex", () => {
    const m = new HexMap<string>();
    m.set(hex(1, -1), "a").set(hex(-3, 2), "b");
    expect(m.size).toBe(2);
    expect(m.get(hex(1, -1))).toBe("a");
    expect(m.has(hex(0, 0))).toBe(false);
    expect(m.delete(hex(1, -1))).toBe(true);
    expect(m.get(hex(1, -1))).toBeUndefined();
  });

  it("require throws for missing hexes", () => {
    expect(() => new HexMap<number>().require(hex(0, 0))).toThrow(RangeError);
  });

  it("iterates hexes and maps values", () => {
    const m = HexMap.fromHexes(hexagonShape(2), (h) => distance(h, hex(0, 0)));
    const doubled = m.map((v) => v * 2);
    for (const [h, v] of doubled.entries()) expect(v).toBe(2 * m.require(h));
    expect([...m.hexes()]).toHaveLength(rangeCount(2));
  });
});

describe("map shapes", () => {
  const unique = (hs: readonly { q: number; r: number }[]) => new Set(hs.map(hexKey)).size;

  it("produces the expected sizes with no duplicates", () => {
    expect(hexagonShape(4)).toHaveLength(rangeCount(4));
    expect(parallelogramShape(5, 3)).toHaveLength(15);
    expect(triangleShape(4)).toHaveLength(10);
    const rect = rectangleShape(7, 5);
    expect(rect).toHaveLength(35);
    expect(unique(rect)).toBe(35);
  });

  it("rectangle shapes cover exactly the offset rectangle", () => {
    for (const h of rectangleShape(6, 4, "even-q")) {
      const o = hexToOffset(h, "even-q");
      expect(o.col >= 0 && o.col < 6 && o.row >= 0 && o.row < 4).toBe(true);
    }
  });

  it("rejects empty or fractional dimensions", () => {
    expect(() => parallelogramShape(0, 3)).toThrow(RangeError);
    expect(() => rectangleShape(2.5, 3)).toThrow(RangeError);
  });
});
