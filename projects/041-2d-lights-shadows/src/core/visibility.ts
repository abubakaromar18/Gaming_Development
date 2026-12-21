import { cross, distance, distanceSq, lerpVec, rectContainsStrict, sub, type Rect, type Vec2 } from "./math";
import { clipSegmentToRect, rectEdges, type Segment } from "./segment";

/**
 * Visibility polygon by angular sweep, O(n log n) for typical scenes.
 *
 * Picture a ray spinning once around the light. At every angle the lit region
 * reaches the nearest wall the ray hits. That nearest wall only changes at
 * angles where some wall starts or stops (its endpoints), so the sweep visits
 * the endpoints in angle order, keeps the walls currently under the ray sorted
 * near-to-far, and records a pair of vertices whenever the front wall changes.
 * Between events the outline follows the front wall, which is a straight line.
 *
 * Preconditions: the segments must not cross each other (they may share or touch
 * endpoints); `splitAtIntersections` guarantees this. `origin` must lie strictly
 * inside `bounds`, which closes the polygon where no wall is hit.
 *
 * Returns the outline in increasing `Math.atan2` order around `origin` (clockwise
 * on a y-down screen). It is star-shaped from `origin`, so a triangle fan from
 * `origin` fills it exactly.
 */
export function computeVisibility(origin: Vec2, segments: readonly Segment[], bounds: Rect): Vec2[] {
  if (!rectContainsStrict(bounds, origin)) {
    throw new RangeError(`light origin (${origin.x}, ${origin.y}) must be strictly inside its bounds`);
  }

  const sweep: SweepSegment[] = [];
  for (const s of segments) {
    const clipped = clipSegmentToRect(s, bounds);
    if (clipped) addSweepSegment(sweep, origin, clipped);
  }
  for (const edge of rectEdges(bounds)) addSweepSegment(sweep, origin, edge);

  const events: SweepEvent[] = [];
  const active: SweepSegment[] = [];
  for (const s of sweep) {
    events.push({ angle: s.angle1, kind: BEGIN, seg: s }, { angle: s.angle2, kind: END, seg: s });
    // The sweep starts at angle -π (pointing left). A segment whose start angle is
    // larger than its end angle wraps across that ray: it is already under the
    // ray when the sweep begins, ends at angle2, and starts again at angle1 for
    // its remaining part up to +π.
    if (s.angle1 > s.angle2) insertActive(active, s, origin);
  }
  // Ends before begins at equal angles, so a wall ending at a shared corner
  // never competes with the wall that continues from it.
  events.sort((e, f) => e.angle - f.angle || e.kind - f.kind);

  const out: Vec2[] = [];
  let i = 0;
  while (i < events.length) {
    const first = events[i]!;
    const angle = first.angle;
    const rayDir = sub(first.kind === BEGIN ? first.seg.p1 : first.seg.p2, origin);
    const before = active[0];
    for (; i < events.length && events[i]!.angle === angle; i++) {
      const e = events[i]!;
      if (e.kind === END) removeActive(active, e.seg);
      else insertActive(active, e.seg, origin);
    }
    const after = active[0];
    if (before === undefined || after === undefined) {
      throw new Error("visibility sweep lost its bounding walls; are the segments non-crossing?");
    }
    if (before !== after) {
      pushDistinct(out, rayHit(origin, rayDir, before));
      pushDistinct(out, rayHit(origin, rayDir, after));
    }
  }
  if (out.length > 1 && distanceSq(out[0]!, out[out.length - 1]!) < DUPLICATE_SQ) out.pop();
  return out;
}

const BEGIN = 1;
const END = 0;

/** Walls closer to the origin's line than this are seen edge-on and cast nothing. */
const EDGE_ON = 1e-7;
/** Fraction of a segment's length that endpoint probes are moved inward (see `inFront`). */
const NUDGE = 1e-5;
const DUPLICATE_SQ = 1e-14;

interface SweepSegment {
  /** Endpoint the sweep reaches first (smaller angle unless wrapping). */
  readonly p1: Vec2;
  readonly p2: Vec2;
  /** Endpoints pulled slightly inward, so shared corners do not confuse side tests. */
  readonly probe1: Vec2;
  readonly probe2: Vec2;
  readonly length: number;
  readonly angle1: number;
  readonly angle2: number;
}

interface SweepEvent {
  readonly angle: number;
  readonly kind: typeof BEGIN | typeof END;
  readonly seg: SweepSegment;
}

/** `+ 0` turns a -0 dy into +0, so points exactly left of the origin always get +π, never -π. */
const angleOf = (origin: Vec2, p: Vec2): number => Math.atan2(p.y - origin.y + 0, p.x - origin.x);

function addSweepSegment(out: SweepSegment[], origin: Vec2, s: Segment): void {
  const length = distance(s.a, s.b);
  if (length === 0) return;
  const turn = cross(sub(s.a, origin), sub(s.b, origin));
  // |turn| / length is the distance from the origin to the segment's line.
  if (Math.abs(turn) <= EDGE_ON * length) return;
  const [p1, p2] = turn > 0 ? [s.a, s.b] : [s.b, s.a];
  const angle1 = angleOf(origin, p1);
  const angle2 = angleOf(origin, p2);
  if (angle1 === angle2) return;
  out.push({
    p1,
    p2,
    probe1: lerpVec(p1, p2, NUDGE),
    probe2: lerpVec(p2, p1, NUDGE),
    length,
    angle1,
    angle2,
  });
}

/** Which side of segment s's line p is on: -1, 0 (on it, within tolerance) or 1. */
function side(s: SweepSegment, p: Vec2): number {
  const c = cross(sub(s.p2, s.p1), sub(p, s.p1)) / s.length;
  return c > EDGE_ON ? 1 : c < -EDGE_ON ? -1 : 0;
}

/**
 * True when `a` is nearer to `origin` than `b` along any ray that hits both.
 *
 * Two non-crossing segments always have one lying entirely on one side of the
 * other's line. If `a` lies on the origin's side of `b`'s line, every ray reaches
 * `a` before crossing that line to reach `b`. This answer is the same at every
 * angle the two share, which is what lets the active list stay sorted without
 * re-sorting as the ray turns.
 */
function inFront(a: SweepSegment, b: SweepSegment, origin: Vec2): boolean {
  const a1 = side(b, a.probe1);
  const a2 = side(b, a.probe2);
  if (a1 * a2 >= 0 && (a1 !== 0 || a2 !== 0)) return (a1 || a2) === side(b, origin);
  const b1 = side(a, b.probe1);
  const b2 = side(a, b.probe2);
  if (b1 * b2 >= 0 && (b1 !== 0 || b2 !== 0)) return (b1 || b2) !== side(a, origin);
  // Collinear overlap: both are equally near, so either order draws the same outline.
  return false;
}

/** Binary insertion keeping `active` sorted nearest-first. */
function insertActive(active: SweepSegment[], s: SweepSegment, origin: Vec2): void {
  let lo = 0;
  let hi = active.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (inFront(active[mid]!, s, origin)) lo = mid + 1;
    else hi = mid;
  }
  active.splice(lo, 0, s);
}

function removeActive(active: SweepSegment[], s: SweepSegment): void {
  const index = active.indexOf(s);
  if (index >= 0) active.splice(index, 1);
}

/** Where the ray `origin + dir·t` meets the line through `s`. */
function rayHit(origin: Vec2, dir: Vec2, s: SweepSegment): Vec2 {
  const e = sub(s.p2, s.p1);
  const t = cross(sub(s.p1, origin), e) / cross(dir, e);
  return { x: origin.x + dir.x * t, y: origin.y + dir.y * t };
}

function pushDistinct(out: Vec2[], p: Vec2): void {
  const last = out[out.length - 1];
  if (last === undefined || distanceSq(last, p) >= DUPLICATE_SQ) out.push(p);
}
