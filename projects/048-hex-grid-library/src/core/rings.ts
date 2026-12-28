/** Rings, spirals and ranges: the "all hexes within N" queries strategy games run constantly. */
import { add, direction, distance, hex, neighbor, scale, type Hex } from "./hex";

const checkRadius = (radius: number): void => {
  if (!Number.isInteger(radius) || radius < 0) throw new RangeError(`radius must be a non-negative integer, got ${radius}`);
};

/** Number of hexes within `radius` of a centre: 1 + 6 + 12 + … = 3N(N + 1) + 1. */
export const rangeCount = (radius: number): number => {
  checkRadius(radius);
  return 3 * radius * (radius + 1) + 1;
};

/**
 * The hexes at exactly `radius` steps, walked as one closed loop.
 *
 * Start `radius` steps out in direction 4, then walk `radius` steps along each of
 * the six directions in turn. Each side of the ring is parallel to one
 * direction, so this visits all 6N hexes once, in order, with no distance checks.
 */
export function ring(center: Hex, radius: number): Hex[] {
  checkRadius(radius);
  if (radius === 0) return [center];
  const out: Hex[] = [];
  let h = add(center, scale(direction(4), radius));
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < radius; step++) {
      out.push(h);
      h = neighbor(h, side);
    }
  }
  return out;
}

/** The centre, then ring 1, ring 2, … up to `radius`: nearest first. */
export function spiral(center: Hex, radius: number): Hex[] {
  checkRadius(radius);
  const out: Hex[] = [center];
  for (let k = 1; k <= radius; k++) out.push(...ring(center, k));
  return out;
}

/**
 * Every hex within `radius`, generated directly from the cube constraint: for each
 * q in [-N, N], r runs over the values that keep |s| ≤ N. No distance tests.
 */
export function range(center: Hex, radius: number): Hex[] {
  checkRadius(radius);
  const out: Hex[] = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const rMin = Math.max(-radius, -dq - radius);
    const rMax = Math.min(radius, -dq + radius);
    for (let dr = rMin; dr <= rMax; dr++) out.push(hex(center.q + dq, center.r + dr));
  }
  return out;
}

/**
 * Hexes within `ra` of `a` and within `rb` of `b`. A range is a box in cube
 * space (each coordinate bounded), so the intersection is just tighter bounds.
 */
export function intersectRanges(a: Hex, ra: number, b: Hex, rb: number): Hex[] {
  checkRadius(ra);
  checkRadius(rb);
  const as = -a.q - a.r;
  const bs = -b.q - b.r;
  const qMin = Math.max(a.q - ra, b.q - rb);
  const qMax = Math.min(a.q + ra, b.q + rb);
  const rMin = Math.max(a.r - ra, b.r - rb);
  const rMax = Math.min(a.r + ra, b.r + rb);
  const sMin = Math.max(as - ra, bs - rb);
  const sMax = Math.min(as + ra, bs + rb);
  const out: Hex[] = [];
  for (let q = qMin; q <= qMax; q++) {
    for (let r = Math.max(rMin, -q - sMax); r <= Math.min(rMax, -q - sMin); r++) out.push(hex(q, r));
  }
  return out;
}

/** True when `h` is within `radius` of `center`. */
export const inRange = (h: Hex, center: Hex, radius: number): boolean => distance(h, center) <= radius;
