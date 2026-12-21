import { describe, expect, it } from "vitest";
import {
  Rng,
  SegmentGrid,
  clipSegmentToRect,
  fanTriangles,
  isConvex,
  pointInPolygon,
  polygonArea,
  rect,
  rectanglePolygon,
  regularPolygon,
  segment,
  segmentBounds,
  segmentIntersection,
  rectsOverlap,
  splitAtIntersections,
  vec,
  withPositiveWinding,
  signedArea,
} from "../src/core";

describe("segments", () => {
  it("finds crossings and touching ends, but not parallels", () => {
    const hit = segmentIntersection(segment(vec(0, 0), vec(10, 10)), segment(vec(0, 10), vec(10, 0)));
    expect(hit!.t).toBeCloseTo(0.5);
    expect(segmentIntersection(segment(vec(0, 0), vec(5, 0)), segment(vec(5, 0), vec(5, 5)))).not.toBeNull();
    expect(segmentIntersection(segment(vec(0, 0), vec(5, 0)), segment(vec(0, 1), vec(5, 1)))).toBeNull();
    expect(segmentIntersection(segment(vec(0, 0), vec(1, 1)), segment(vec(3, 0), vec(0, 3)))).toBeNull();
  });

  it("splits crossing segments into pieces that only meet at endpoints", () => {
    const pieces = splitAtIntersections([
      segment(vec(0, 0), vec(10, 10)),
      segment(vec(0, 10), vec(10, 0)),
      segment(vec(5, -5), vec(5, 0.0)),
    ]);
    expect(pieces).toHaveLength(4 + 1);
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const h = segmentIntersection(pieces[i]!, pieces[j]!);
        if (h) expect(h.t < 1e-9 || h.t > 1 - 1e-9).toBe(true);
      }
    }
  });

  it("splits at a T-junction so the stem's end becomes a shared vertex", () => {
    const pieces = splitAtIntersections([segment(vec(0, 0), vec(10, 0)), segment(vec(4, 0), vec(4, 5))]);
    expect(pieces).toHaveLength(3);
  });

  it("clips to a rectangle with Liang–Barsky", () => {
    const r = rect(0, 0, 10, 10);
    expect(clipSegmentToRect(segment(vec(-5, 5), vec(15, 5)), r)).toEqual(segment(vec(0, 5), vec(10, 5)));
    expect(clipSegmentToRect(segment(vec(-5, -5), vec(-1, 20)), r)).toBeNull();
    const inside = segment(vec(1, 1), vec(2, 2));
    expect(clipSegmentToRect(inside, r)).toEqual(inside);
  });
});

describe("polygons", () => {
  it("computes area, containment and convexity", () => {
    const sq = rectanglePolygon(vec(5, 5), 10, 4, 0.3);
    expect(polygonArea(sq)).toBeCloseTo(40);
    expect(pointInPolygon(vec(5, 5), sq)).toBe(true);
    expect(pointInPolygon(vec(5, 9), sq)).toBe(false);
    expect(isConvex(regularPolygon(vec(0, 0), 3, 6))).toBe(true);
    expect(isConvex([vec(0, 0), vec(4, 0), vec(1, 1), vec(0, 4)])).toBe(false);
  });

  it("normalises winding", () => {
    const cw = [vec(0, 0), vec(0, 1), vec(1, 1), vec(1, 0)];
    expect(signedArea(withPositiveWinding(cw))).toBeGreaterThan(0);
  });

  it("fan-triangulates a star-shaped ring without losing area", () => {
    const ring = regularPolygon(vec(3, 4), 10, 7);
    const tris = fanTriangles(vec(3, 4), ring);
    expect(tris).toHaveLength(7 * 6);
    let area = 0;
    for (let i = 0; i < tris.length; i += 6) {
      area += Math.abs((tris[i + 2]! - tris[i]!) * (tris[i + 5]! - tris[i + 1]!) - (tris[i + 4]! - tris[i]!) * (tris[i + 3]! - tris[i + 1]!)) / 2;
    }
    expect(area).toBeCloseTo(polygonArea(ring));
  });
});

describe("SegmentGrid", () => {
  it("returns every segment whose box overlaps a query, each exactly once", () => {
    const rng = new Rng(5);
    const bounds = rect(0, 0, 800, 600);
    const segs = Array.from({ length: 300 }, () => {
      const a = vec(rng.range(0, 800), rng.range(0, 600));
      return segment(a, vec(a.x + rng.range(-150, 150), a.y + rng.range(-150, 150)));
    });
    const grid = new SegmentGrid(bounds, 64);
    grid.build(segs);
    for (let q = 0; q < 50; q++) {
      const x = rng.range(0, 700);
      const y = rng.range(0, 500);
      const area = rect(x, y, x + rng.range(5, 200), y + rng.range(5, 200));
      const found = grid.query(area);
      expect(new Set(found).size).toBe(found.length);
      const expected = segs.flatMap((s, i) => (rectsOverlap(segmentBounds(s), area) ? [i] : []));
      for (const i of expected) expect(found).toContain(i);
    }
  });

  it("rejects a non-positive cell size", () => {
    expect(() => new SegmentGrid(rect(0, 0, 10, 10), 0)).toThrow(RangeError);
  });
});
