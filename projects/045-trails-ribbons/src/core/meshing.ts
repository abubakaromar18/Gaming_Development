import type { TrailPreset } from "./presets";
import { buildRibbon, buildSwoosh, type Edge, type RibbonMesh } from "./ribbon";
import { catmullRom, mirrorPoint, smoothPath, VEC_SPLINE, type Spline } from "./smoothing";
import type { Trail } from "./trail";
import type { Curve } from "./curves";
import type { Vec2 } from "./vec";

/** The full pipeline for a point trail: samples → (optional) spline → triangle strip. */
export function meshTrail(trail: Trail<Vec2>, preset: TrailPreset, now: number, smooth: boolean): RibbonMesh {
  const points = trail.points(now);
  return buildRibbon(smooth ? smoothPath(points, preset.subdivisions, VEC_SPLINE) : points, preset.style);
}

/** Splines both sides of a swept edge with the same parameter, so the pairs stay matched. */
export const EDGE_SPLINE: Spline<Edge> = {
  blend: (p0, p1, p2, p3, t) => ({
    a: catmullRom(p0.a, p1.a, p2.a, p3.a, t),
    b: catmullRom(p0.b, p1.b, p2.b, p3.b, t),
  }),
  mirror: (about, other) => ({ a: mirrorPoint(about.a, other.a), b: mirrorPoint(about.b, other.b) }),
};

export function meshSwoosh(trail: Trail<Edge>, alpha: Curve, subdivisions: number, now: number, smooth: boolean): RibbonMesh {
  const points = trail.points(now);
  return buildSwoosh(smooth ? smoothPath(points, subdivisions, EDGE_SPLINE) : points, alpha);
}
