import { fromAngle, rectContainsStrict, type Rect, type Vec2 } from "./math";
import { clipSegmentToRect, rayHitDistance, rectEdges, type Segment } from "./segment";

/**
 * The classic "cast three rays at every corner" visibility polygon, O(n²).
 *
 * For each endpoint it casts one ray straight at it and two rays just to either
 * side, so the outline both stops at the corner and continues past it to the
 * wall behind. Every ray is tested against every wall. It is simple enough to
 * trust, which makes it the oracle the sweep is tested and benchmarked against,
 * and it tolerates crossing segments, which the sweep does not.
 */
export function computeVisibilityByRaycast(
  origin: Vec2,
  segments: readonly Segment[],
  bounds: Rect,
  spread = 1e-5,
): Vec2[] {
  if (!rectContainsStrict(bounds, origin)) {
    throw new RangeError(`light origin (${origin.x}, ${origin.y}) must be strictly inside its bounds`);
  }
  const walls: Segment[] = [];
  for (const s of segments) {
    const c = clipSegmentToRect(s, bounds);
    if (c) walls.push(c);
  }
  walls.push(...rectEdges(bounds));

  const angles: number[] = [];
  for (const w of walls) {
    for (const p of [w.a, w.b]) {
      const a = Math.atan2(p.y - origin.y, p.x - origin.x);
      angles.push(a - spread, a, a + spread);
    }
  }
  angles.sort((x, y) => x - y);

  const out: Vec2[] = [];
  for (const angle of angles) {
    const dir = fromAngle(angle);
    let nearest = Infinity;
    for (const w of walls) {
      const t = rayHitDistance(origin, dir, w);
      if (t !== null && t < nearest) nearest = t;
    }
    if (nearest < Infinity) out.push({ x: origin.x + dir.x * nearest, y: origin.y + dir.y * nearest });
  }
  return out;
}

/** Brute-force line of sight: no wall strictly blocks the open segment from `from` to `to`. */
export function hasLineOfSight(from: Vec2, to: Vec2, segments: readonly Segment[]): boolean {
  const dir = { x: to.x - from.x, y: to.y - from.y };
  for (const s of segments) {
    const t = rayHitDistance(from, dir, s);
    if (t !== null && t > 1e-9 && t < 1 - 1e-9) return false;
  }
  return true;
}
