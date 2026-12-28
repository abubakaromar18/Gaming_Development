import { describe, expect, it } from "vitest";
import { fieldOfView, hasLineOfSight, hex, hexKey, HexMap, range, type Hex } from "../src/core";

const walls = (hs: Hex[]) => {
  const set = new Set(hs.map(hexKey));
  return (h: Hex) => set.has(hexKey(h));
};

describe("line of sight", () => {
  it("sees everything on open ground", () => {
    const visible = fieldOfView(hex(0, 0), 4, () => false);
    expect(visible.size).toBe(range(hex(0, 0), 4).length);
  });

  it("a wall is visible but hides what is behind it", () => {
    const opaque = walls([hex(2, 0)]);
    expect(hasLineOfSight(hex(0, 0), hex(2, 0), opaque)).toBe(true);
    expect(hasLineOfSight(hex(0, 0), hex(3, 0), opaque)).toBe(false);
    expect(hasLineOfSight(hex(0, 0), hex(4, 0), opaque)).toBe(false);
  });

  it("the viewer's own hex is always visible, even if opaque", () => {
    expect(fieldOfView(hex(1, 1), 2, () => true).has(hexKey(hex(1, 1)))).toBe(true);
  });

  it("a line along an edge is blocked only when both sides are blocked", () => {
    // From the origin to (1, -2) the line grazes the edge between (1, -1) and (0, -1).
    const target = hex(1, -2);
    expect(hasLineOfSight(hex(0, 0), target, walls([hex(1, -1)]))).toBe(true);
    expect(hasLineOfSight(hex(0, 0), target, walls([hex(0, -1)]))).toBe(true);
    expect(hasLineOfSight(hex(0, 0), target, walls([hex(1, -1), hex(0, -1)]))).toBe(false);
  });

  it("a ring of walls confines vision to the inside plus the walls", () => {
    const ringWalls = [hex(2, 0), hex(2, -1), hex(2, -2), hex(1, -2), hex(0, -2), hex(-1, -1), hex(-2, 0), hex(-2, 1), hex(-2, 2), hex(-1, 2), hex(0, 2), hex(1, 1)];
    const visible = fieldOfView(hex(0, 0), 6, walls(ringWalls));
    expect(visible.size).toBe(range(hex(0, 0), 2).length);
  });

  it("works with a map-backed opacity function", () => {
    const map = HexMap.fromHexes(range(hex(0, 0), 3), (h) => h.q === 1 && h.r === 0);
    const visible = fieldOfView(hex(0, 0), 3, (h) => map.get(h) ?? true);
    expect(visible.has(hexKey(hex(1, 0)))).toBe(true);
    expect(visible.has(hexKey(hex(2, 0)))).toBe(false);
    expect(visible.has(hexKey(hex(-3, 0)))).toBe(true);
  });
});
