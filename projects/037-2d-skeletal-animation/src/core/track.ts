/** One animated number over time: keyframes plus how to travel between them. */

/**
 * How the segment *leaving* a key is interpolated.
 *  - `stepped`: hold, then jump. For swaps and snappy cuts.
 *  - `linear`: constant speed.
 *  - `smooth`: cubic Hermite through neighbouring keys. Velocity is continuous
 *    across keys, so dense motion such as a walk cycle does not tick.
 *  - `[x1, y1, x2, y2]`: cubic Bezier easing, as in CSS and most animation tools.
 */
export type Bezier = readonly [number, number, number, number];
export type Curve = "stepped" | "linear" | "smooth" | Bezier;

export interface Key {
  readonly time: number;
  readonly value: number;
  readonly curve: Curve;
}

export interface Track {
  readonly times: Float64Array;
  readonly values: Float64Array;
  readonly curves: readonly Curve[];
  /** Velocity through each key, used by `smooth` segments. */
  readonly tangents: Float64Array;
}

/**
 * Compiles keys (already validated and sorted) into a track. In a `closed`
 * track the first and last keys are the same instant of a loop, so their
 * tangents look across the seam. Values may differ by whole turns there.
 */
export function buildTrack(keys: readonly Key[], closed: boolean): Track {
  const times = Float64Array.from(keys, (k) => k.time);
  const values = Float64Array.from(keys, (k) => k.value);
  return { times, values, curves: keys.map((k) => k.curve), tangents: computeTangents(times, values, closed) };
}

/** Catmull-Rom tangents, generalised to uneven key spacing. */
function computeTangents(times: Float64Array, values: Float64Array, closed: boolean): Float64Array {
  const last = times.length - 1;
  const tangents = new Float64Array(times.length);
  if (last < 1) return tangents;
  const slope = (i: number, j: number): number => (values[j]! - values[i]!) / (times[j]! - times[i]!);
  for (let i = 1; i < last; i++) tangents[i] = slope(i - 1, i + 1);
  if (closed) {
    const rise = values[1]! - values[0]! + (values[last]! - values[last - 1]!);
    const run = times[1]! - times[0]! + (times[last]! - times[last - 1]!);
    tangents[0] = tangents[last] = rise / run;
  } else {
    tangents[0] = slope(0, 1);
    tangents[last] = slope(last - 1, last);
  }
  return tangents;
}

/** Evaluates the track, holding the end values outside its key range. */
export function sampleTrack(track: Track, time: number): number {
  const { times, values } = track;
  const last = times.length - 1;
  if (time <= times[0]!) return values[0]!;
  if (time >= times[last]!) return values[last]!;

  const i = segmentAt(times, time);
  const from = values[i]!;
  const to = values[i + 1]!;
  const span = times[i + 1]! - times[i]!;
  const u = (time - times[i]!) / span;
  const curve = track.curves[i]!;
  if (curve === "linear") return from + (to - from) * u;
  if (curve === "stepped") return from;
  if (curve === "smooth") return hermite(from, track.tangents[i]! * span, to, track.tangents[i + 1]! * span, u);
  return from + (to - from) * bezierEase(curve, u);
}

/** Binary search for i with times[i] <= time < times[i + 1]. */
function segmentAt(times: Float64Array, time: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= time) lo = mid;
    else hi = mid;
  }
  return lo;
}

function hermite(p0: number, m0: number, p1: number, m1: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * p1 + (u3 - u2) * m1;
}

const bezierAxis = (p1: number, p2: number, s: number): number => {
  const r = 1 - s;
  return 3 * r * r * s * p1 + 3 * r * s * s * p2 + s * s * s;
};

const BEZIER_TOLERANCE = 1e-7;

/**
 * Eased progress at time fraction `u`. The curve is parametric, so first solve
 * x(s) = u, then read y(s). Newton's method converges in a few steps but can
 * escape where the curve is flat, so every iterate is kept inside a bisection
 * bracket. x(s) is monotonic because the control x values lie in [0, 1].
 */
export function bezierEase([x1, y1, x2, y2]: Bezier, u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let s = u;
  for (let iteration = 0; iteration < 40; iteration++) {
    const error = bezierAxis(x1, x2, s) - u;
    if (Math.abs(error) < BEZIER_TOLERANCE) break;
    if (error > 0) hi = s;
    else lo = s;
    const r = 1 - s;
    const slope = 3 * r * r * x1 + 6 * r * s * (x2 - x1) + 3 * s * s * (1 - x2);
    const newton = s - error / slope;
    s = newton > lo && newton < hi ? newton : (lo + hi) / 2;
  }
  return bezierAxis(y1, y2, s);
}
