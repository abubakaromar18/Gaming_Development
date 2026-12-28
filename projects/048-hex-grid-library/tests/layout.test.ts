import { describe, expect, it } from "vitest";
import {
  boundsOf,
  createLayout,
  fitLayout,
  hex,
  hexagonShape,
  hexToPixel,
  neighbors,
  ORIGIN,
  pixelToHex,
  polygonCorners,
  type OrientationName,
} from "../src/core";
import { randomHexes } from "./helpers";

const ORIENTS: OrientationName[] = ["pointy", "flat"];

describe("hex ↔ pixel", () => {
  it("maps the origin hex to the layout origin", () => {
    const layout = createLayout("pointy", 20, { x: 100, y: 50 });
    expect(hexToPixel(layout, ORIGIN)).toEqual({ x: 100, y: 50 });
  });

  it("places neighbours sqrt(3) × size apart in both orientations", () => {
    for (const o of ORIENTS) {
      const layout = createLayout(o, 10);
      const c = hexToPixel(layout, ORIGIN);
      for (const n of neighbors(ORIGIN)) {
        const p = hexToPixel(layout, n);
        expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(Math.sqrt(3) * 10, 9);
      }
    }
  });

  it("pointy-top grids put the east neighbour on the same row; flat-top grids on the same column for r", () => {
    expect(hexToPixel(createLayout("pointy", 10), hex(1, 0)).y).toBeCloseTo(0, 9);
    expect(hexToPixel(createLayout("flat", 10), hex(0, 1)).x).toBeCloseTo(0, 9);
  });

  it("pixelToHex inverts hexToPixel, and picks the right hex anywhere inside it", () => {
    for (const o of ORIENTS) {
      const layout = createLayout(o, { x: 17, y: 13 }, { x: 300, y: 200 });
      for (const h of randomHexes(50, 12)) {
        const c = hexToPixel(layout, h);
        expect(pixelToHex(layout, c)).toEqual(h);
        // 80% of the way from the centre towards each corner is still inside the hex.
        for (const corner of polygonCorners(layout, h)) {
          const inside = { x: c.x + (corner.x - c.x) * 0.8, y: c.y + (corner.y - c.y) * 0.8 };
          expect(pixelToHex(layout, inside)).toEqual(h);
        }
      }
    }
  });

  it("puts every corner `size` away from the centre", () => {
    const layout = createLayout("flat", 12);
    const corners = polygonCorners(layout, hex(2, -1));
    const c = hexToPixel(layout, hex(2, -1));
    expect(corners).toHaveLength(6);
    for (const p of corners) expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeCloseTo(12, 9);
    // Flat-top: corner 0 points straight right.
    expect(corners[0]!.y).toBeCloseTo(c.y, 9);
  });

  it("rejects bad sizes", () => {
    expect(() => createLayout("pointy", 0)).toThrow(RangeError);
    expect(() => createLayout("pointy", { x: 1, y: NaN })).toThrow(RangeError);
  });
});

describe("fitLayout", () => {
  it("centres a map inside the viewport and respects padding", () => {
    for (const o of ORIENTS) {
      const shape = hexagonShape(5);
      const layout = fitLayout(o, shape, 800, 600, 20);
      const b = boundsOf(layout, shape);
      expect(b.minX).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(b.minY).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(b.maxX).toBeLessThanOrEqual(780 + 1e-9);
      expect(b.maxY).toBeLessThanOrEqual(580 + 1e-9);
      expect((b.minX + b.maxX) / 2).toBeCloseTo(400, 6);
      expect((b.minY + b.maxY) / 2).toBeCloseTo(300, 6);
    }
    expect(() => boundsOf(createLayout("pointy", 1), [])).toThrow(RangeError);
  });
});
