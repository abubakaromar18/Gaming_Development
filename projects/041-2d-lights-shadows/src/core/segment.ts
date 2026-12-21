import { cross, distance, dot, lerpVec, rect, sub, vec, type Rect, type Vec2 } from "./math";

/** A line segment: the unit every shadow caster is reduced to. */
export interface Segment {
  readonly a: Vec2;
  readonly b: Vec2;
}

export const segment = (a: Vec2, b: Vec2): Segment => ({ a, b });

/** Closed polygon outline as segments: p0→p1, p1→p2, …, pn→p0. */
export function polygonEdges(points: readonly Vec2[]): Segment[] {
  const edges: Segment[] = [];
  for (let i = 0; i < points.length; i++) {
    edges.push(segment(points[i]!, points[(i + 1) % points.length]!));
  }
  return edges;
}

export function rectEdges(r: Rect): Segment[] {
  return polygonEdges([vec(r.minX, r.minY), vec(r.maxX, r.minY), vec(r.maxX, r.maxY), vec(r.minX, r.maxY)]);
}

export const segmentBounds = (s: Segment): Rect =>
  rect(Math.min(s.a.x, s.b.x), Math.min(s.a.y, s.b.y), Math.max(s.a.x, s.b.x), Math.max(s.a.y, s.b.y));

/**
 * Intersection of segments p and q as parameters along each (point = p.a + t·(p.b−p.a)
 * = q.a + u·(q.b−q.a)). Touching counts. Parallel segments report null, even when
 * they overlap: overlapping collinear walls cast identical shadows, so callers never
 * need the overlap.
 */
export function segmentIntersection(p: Segment, q: Segment): { t: number; u: number } | null {
  const r = sub(p.b, p.a);
  const s = sub(q.b, q.a);
  const denom = cross(r, s);
  if (Math.abs(denom) < 1e-12 * (Math.abs(r.x) + Math.abs(r.y)) * (Math.abs(s.x) + Math.abs(s.y))) {
    return null;
  }
  const qp = sub(q.a, p.a);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/** Distance along the ray `origin + dir·t` (t ≥ 0) to segment `s`, or null on a miss. */
export function rayHitDistance(origin: Vec2, dir: Vec2, s: Segment): number | null {
  const e = sub(s.b, s.a);
  const denom = cross(dir, e);
  if (denom === 0) return null;
  const ao = sub(s.a, origin);
  const t = cross(ao, e) / denom;
  const u = cross(ao, dir) / denom;
  return t >= 0 && u >= 0 && u <= 1 ? t : null;
}

export function closestPointOnSegment(p: Vec2, s: Segment): Vec2 {
  const e = sub(s.b, s.a);
  const lenSq = dot(e, e);
  if (lenSq === 0) return s.a;
  const t = Math.max(0, Math.min(1, dot(sub(p, s.a), e) / lenSq));
  return lerpVec(s.a, s.b, t);
}

/** Liang–Barsky clip of a segment to a rectangle; null when nothing is inside. */
export function clipSegmentToRect(s: Segment, r: Rect): Segment | null {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  let t0 = 0;
  let t1 = 1;
  const edges: ReadonlyArray<readonly [number, number]> = [
    [-dx, s.a.x - r.minX],
    [dx, r.maxX - s.a.x],
    [-dy, s.a.y - r.minY],
    [dy, r.maxY - s.a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  if (t1 - t0 <= 0) return null;
  return segment(
    t0 === 0 ? s.a : lerpVec(s.a, s.b, t0),
    t1 === 1 ? s.b : lerpVec(s.a, s.b, t1),
  );
}

/** Minimum piece length kept by `splitAtIntersections`, in world units. */
const MIN_PIECE = 1e-6;

/**
 * Splits every segment wherever another one crosses or touches its interior, so
 * the result only meets at endpoints. The visibility sweep needs this: its
 * "which wall is closer" ordering is only stable for walls that never cross.
 *
 * `candidates(i)` narrows the pairs tested (a spatial grid passes nearby
 * segments); by default every pair is tested.
 */
export function splitAtIntersections(
  segments: readonly Segment[],
  candidates?: (index: number) => Iterable<number>,
): Segment[] {
  const out: Segment[] = [];
  const allIndices = candidates ? null : segments.map((_, i) => i);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    const len = distance(s.a, s.b);
    if (len < MIN_PIECE) continue;
    const cuts: number[] = [];
    for (const j of candidates ? candidates(i) : allIndices!) {
      if (j === i) continue;
      const hit = segmentIntersection(s, segments[j]!);
      if (hit && hit.t * len > MIN_PIECE && (1 - hit.t) * len > MIN_PIECE) cuts.push(hit.t);
    }
    if (cuts.length === 0) {
      out.push(s);
      continue;
    }
    cuts.sort((x, y) => x - y);
    let start = s.a;
    let lastT = 0;
    for (const t of cuts) {
      if ((t - lastT) * len < MIN_PIECE) continue;
      const p = lerpVec(s.a, s.b, t);
      out.push(segment(start, p));
      start = p;
      lastT = t;
    }
    out.push(segment(start, s.b));
  }
  return out;
}
