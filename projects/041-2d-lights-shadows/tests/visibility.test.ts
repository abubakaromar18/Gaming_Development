import { describe, expect, it } from "vitest";
import {
  Rng,
  closestPointOnSegment,
  computeVisibility,
  computeVisibilityByRaycast,
  distance,
  hasLineOfSight,
  pointInPolygon,
  polygonArea,
  polygonEdges,
  rect,
  rectEdges,
  rectanglePolygon,
  segment,
  splitAtIntersections,
  vec,
  type Segment,
  type Vec2,
} from "../src/core";
import { freePoint, randomScene } from "./helpers";

const bounds = rect(0, 0, 100, 100);

/** True when p is far enough from every wall and every corner's ray that "lit or not" is unambiguous. */
function unambiguous(origin: Vec2, p: Vec2, segments: readonly Segment[]): boolean {
  const pa = Math.atan2(p.y - origin.y, p.x - origin.x);
  for (const s of segments) {
    if (distance(closestPointOnSegment(p, s), p) < 0.05) return false;
    for (const e of [s.a, s.b]) {
      const ea = Math.atan2(e.y - origin.y, e.x - origin.x);
      const d = Math.abs(((pa - ea + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      if (d < 1e-4) return false;
    }
  }
  return true;
}

function angles(origin: Vec2, poly: readonly Vec2[]): number[] {
  return poly.map((p) => Math.atan2(p.y - origin.y, p.x - origin.x));
}

describe("computeVisibility", () => {
  it("lights the whole room when nothing is in the way", () => {
    const poly = computeVisibility(vec(30, 70), [], bounds);
    expect(poly).toHaveLength(4);
    expect(polygonArea(poly)).toBeCloseTo(100 * 100, 6);
  });

  it("casts the exact shadow of a square", () => {
    // Square x∈[50,70], y∈[40,60] seen from (20,50). The rays through the near
    // corners (50,40) and (50,60) spread by 10/30 per unit of x, so at x=100 the
    // shadow spans y∈[23.33, 76.67]. The unlit region (square included) is the
    // trapezoid between x=50 (height 20) and x=100 (height 53.33).
    const walls = polygonEdges(rectanglePolygon(vec(60, 50), 20, 20));
    const poly = computeVisibility(vec(20, 50), walls, bounds);
    const shadow = ((20 + 53.333333333) / 2) * 50;
    expect(polygonArea(poly)).toBeCloseTo(100 * 100 - shadow, 3);
  });

  it("returns vertices in increasing angle order", () => {
    const scene = randomScene(new Rng(3), 12);
    const origin = freePoint(new Rng(4), scene);
    const poly = computeVisibility(origin, scene.segments, scene.bounds);
    const a = angles(origin, poly);
    for (let i = 1; i < a.length; i++) expect(a[i]!).toBeGreaterThanOrEqual(a[i - 1]! - 1e-9);
  });

  it("agrees with brute-force line of sight on random scenes", () => {
    const rng = new Rng(2026);
    let checked = 0;
    for (let scene = 0; scene < 40; scene++) {
      const s = randomScene(rng, rng.int(1, 18));
      const all = [...s.segments, ...rectEdges(s.bounds)];
      const origin = freePoint(rng, s);
      const poly = computeVisibility(origin, s.segments, s.bounds);
      for (let k = 0; k < 150; k++) {
        const p = vec(rng.range(1, 999), rng.range(1, 699));
        if (!unambiguous(origin, p, all)) continue;
        expect(pointInPolygon(p, poly), `scene ${scene}, point (${p.x}, ${p.y})`).toBe(
          hasLineOfSight(origin, p, s.segments),
        );
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(4000);
  });

  it("matches the ray-casting reference area on random scenes", () => {
    const rng = new Rng(77);
    for (let i = 0; i < 30; i++) {
      const s = randomScene(rng, rng.int(1, 25));
      const origin = freePoint(rng, s);
      const sweep = polygonArea(computeVisibility(origin, s.segments, s.bounds));
      const rays = polygonArea(computeVisibilityByRaycast(origin, s.segments, s.bounds));
      expect(Math.abs(sweep - rays) / rays).toBeLessThan(1e-3);
    }
  });

  it("only places vertices on walls or the bounds", () => {
    const s = randomScene(new Rng(9), 15);
    const origin = freePoint(new Rng(10), s);
    const walls = [...s.segments, ...rectEdges(s.bounds)];
    for (const v of computeVisibility(origin, s.segments, s.bounds)) {
      const nearest = Math.min(...walls.map((w) => distance(closestPointOnSegment(v, w), v)));
      expect(nearest).toBeLessThan(1e-6);
    }
  });

  it("is confined to the room when the light is inside a closed box", () => {
    const walls = polygonEdges(rectanglePolygon(vec(50, 50), 30, 20));
    const poly = computeVisibility(vec(45, 52), walls, bounds);
    expect(polygonArea(poly)).toBeCloseTo(600, 6);
  });

  it("handles shared corners, T-junctions and walls seen edge-on", () => {
    // A "T" of two walls that touch, a wall pointing straight at the light, and
    // a corner exactly on the ray to the left of the light (the ±π seam).
    const walls = splitAtIntersections([
      segment(vec(40, 20), vec(40, 80)),
      segment(vec(40, 50), vec(70, 50)),
      segment(vec(10, 30), vec(25, 30)), // collinear with the light: edge-on
      segment(vec(5, 30), vec(5, 45)), // ends exactly at angle π from the light
    ]);
    const origin = vec(30, 30);
    const poly = computeVisibility(origin, walls, bounds);
    const reference = computeVisibilityByRaycast(origin, walls, bounds);
    expect(Math.abs(polygonArea(poly) - polygonArea(reference))).toBeLessThan(0.05);
    expect(pointInPolygon(vec(60, 40), poly)).toBe(false); // behind the T stem
    expect(pointInPolygon(vec(35, 60), poly)).toBe(true);
  });

  it("clips walls that leave the bounds", () => {
    const poly = computeVisibility(vec(50, 50), [segment(vec(80, -50), vec(80, 150))], bounds);
    expect(polygonArea(poly)).toBeCloseTo(80 * 100, 6);
  });

  it("rejects a light outside its bounds", () => {
    expect(() => computeVisibility(vec(100, 50), [], bounds)).toThrow(RangeError);
  });
});
