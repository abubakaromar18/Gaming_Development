import { add, cross, fromAngle, sub, vec, type Vec2 } from "./math";

/** Signed shoelace area. Positive for counter-clockwise in a y-up frame (clockwise on a y-down screen). */
export function signedArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    sum += p.x * q.y - q.x * p.y;
  }
  return sum / 2;
}

export const polygonArea = (points: readonly Vec2[]): number => Math.abs(signedArea(points));

/** Even–odd point-in-polygon test. Works for any simple polygon, convex or not. */
export function pointInPolygon(p: Vec2, points: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** True when every turn has the same sign (collinear runs allowed). */
export function isConvex(points: readonly Vec2[]): boolean {
  if (points.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const c = points[(i + 2) % points.length]!;
    const turn = cross(sub(b, a), sub(c, b));
    if (Math.abs(turn) < 1e-9) continue;
    const s = Math.sign(turn);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}

/** Same polygon with a consistent winding (positive signed area). */
export const withPositiveWinding = (points: readonly Vec2[]): Vec2[] =>
  signedArea(points) < 0 ? [...points].reverse() : [...points];

/**
 * Fan triangulation around `apex`, as a flat [x0,y0, x1,y1, x2,y2, …] list.
 * Valid for any polygon that is star-shaped from `apex`; a visibility polygon is
 * star-shaped from its light by construction, and a convex polygon is
 * star-shaped from any of its vertices.
 */
export function fanTriangles(apex: Vec2, ring: readonly Vec2[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    out.push(apex.x, apex.y, p.x, p.y, q.x, q.y);
  }
  return out;
}

export function rectanglePolygon(center: Vec2, width: number, height: number, angle = 0): Vec2[] {
  const hw = width / 2;
  const hh = height / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [vec(-hw, -hh), vec(hw, -hh), vec(hw, hh), vec(-hw, hh)].map((p) =>
    add(center, vec(p.x * c - p.y * s, p.x * s + p.y * c)),
  );
}

export function regularPolygon(center: Vec2, radius: number, sides: number, angle = 0): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < sides; i++) out.push(add(center, fromAngle(angle + (i / sides) * 2 * Math.PI, radius)));
  return out;
}
