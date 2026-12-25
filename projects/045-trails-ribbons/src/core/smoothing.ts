import type { LifePoint } from "./trail";
import { sub, add, vec, type Vec2 } from "./vec";

/**
 * Fast emitters (a sword tip, a bullet) move many pixels between samples, so
 * a raw polyline shows visible corners. Catmull-Rom splines pass through
 * every sample and add `subdivisions - 1` curved points between each pair,
 * giving a smooth arc without sampling the simulation any faster.
 */
export interface Spline<P> {
  /** Point between p1 (t = 0) and p2 (t = 1), shaped by neighbours p0 and p3. */
  blend(p0: P, p1: P, p2: P, p3: P, t: number): P;
  /** Reflect `other` through `about`: the phantom neighbour used past each end of the path. */
  mirror(about: P, other: P): P;
}

/** Uniform Catmull-Rom between p1 (t = 0) and p2 (t = 1). */
export function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number): number =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
  return vec(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y));
}

export const mirrorPoint = (about: Vec2, other: Vec2): Vec2 => add(about, sub(about, other));

export const VEC_SPLINE: Spline<Vec2> = { blend: catmullRom, mirror: mirrorPoint };

/**
 * Resample `points` with `spline`, inserting `subdivisions - 1` points per span.
 * Life is interpolated linearly. Past each end, a phantom neighbour mirrored
 * through the end sample keeps the end spans as straight as the data (simply
 * repeating the end sample would bunch points up near the ends).
 * Output length is (n - 1) * subdivisions + 1.
 */
export function smoothPath<P>(points: readonly LifePoint<P>[], subdivisions: number, spline: Spline<P>): LifePoint<P>[] {
  if (!Number.isInteger(subdivisions) || subdivisions < 1) {
    throw new RangeError(`subdivisions must be a positive integer, got ${subdivisions}`);
  }
  if (subdivisions === 1 || points.length < 3) return points.slice();
  const values = points.map((p) => p.value);
  const last = values.length - 1;
  const before = spline.mirror(values[0]!, values[1]!);
  const after = spline.mirror(values[last]!, values[last - 1]!);
  const out: LifePoint<P>[] = [];
  for (let i = 0; i < last; i++) {
    const p0 = i === 0 ? before : values[i - 1]!;
    const p3 = i + 1 === last ? after : values[i + 2]!;
    const a = points[i]!;
    const b = points[i + 1]!;
    out.push(a);
    for (let s = 1; s < subdivisions; s++) {
      const t = s / subdivisions;
      out.push({ value: spline.blend(p0, a.value, b.value, p3, t), life: a.life + (b.life - a.life) * t });
    }
  }
  out.push(points[last]!);
  return out;
}
