import type { Curve } from "./curves";
import type { LifePoint } from "./trail";
import { add, clamp, distance, dot, normalize, perp, scale, sub, type Vec2 } from "./vec";

/**
 * Ribbon meshing: turn a polyline into a triangle strip.
 *
 * Every point becomes a vertex pair (left, right) offset along the point's
 * normal by half the ribbon width. Consecutive pairs form a quad, i.e. two
 * triangles. The buffers are laid out exactly like a GPU vertex/index buffer
 * so a WebGL renderer could upload them as-is; the Canvas renderer in
 * ../view walks the same indices.
 *
 *   left   0───2───4───6
 *          │ ╲ │ ╲ │ ╲ │      triangles (0,1,2) (2,1,3) (2,3,4) ...
 *   right  1───3───5───7
 */
export interface RibbonStyle {
  /** Full width in world units at a width-curve value of 1. */
  readonly width: number;
  readonly widthCurve: Curve;
  readonly alphaCurve: Curve;
  /**
   * Interior points use a miter (the bisector of the two segment normals) so
   * the ribbon keeps its width around corners. At sharp turns the miter grows
   * toward infinity; it is clamped to `miterLimit` × half-width.
   */
  readonly miterLimit: number;
}

export interface RibbonMesh {
  readonly vertexCount: number;
  /** x, y per vertex. */
  readonly positions: Float32Array;
  /** Opacity per vertex, 0..1. */
  readonly alphas: Float32Array;
  /** Texture coordinate along the ribbon, 0 at the tail and 1 at the head. */
  readonly us: Float32Array;
  /** Triangle list, three vertex indices per triangle. */
  readonly indices: Uint16Array;
}

/** A pair of points swept together, e.g. a blade's base and tip. */
export interface Edge {
  readonly a: Vec2;
  readonly b: Vec2;
}

const MAX_PAIRS = 65536 / 2;
const EPSILON = 1e-6;

export const EMPTY_MESH: RibbonMesh = {
  vertexCount: 0,
  positions: new Float32Array(0),
  alphas: new Float32Array(0),
  us: new Float32Array(0),
  indices: new Uint16Array(0),
};

export function validateStyle(style: RibbonStyle): void {
  if (!(style.width >= 0)) throw new RangeError(`width must be >= 0, got ${style.width}`);
  if (!(style.miterLimit >= 1)) throw new RangeError(`miterLimit must be >= 1, got ${style.miterLimit}`);
}

/** Index buffer for `pairCount` vertex pairs laid out as a strip: 2 triangles per quad, consistent winding. */
export function stripIndices(pairCount: number): Uint16Array {
  if (pairCount > MAX_PAIRS) throw new RangeError(`ribbon too long for 16-bit indices: ${pairCount} pairs`);
  const quads = Math.max(0, pairCount - 1);
  const indices = new Uint16Array(quads * 6);
  for (let i = 0; i < quads; i++) {
    const v = i * 2;
    indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  }
  return indices;
}

/** Drop points that sit on top of their predecessor; they have no direction and would produce NaN normals. */
function dedupe(points: readonly LifePoint<Vec2>[]): LifePoint<Vec2>[] {
  const out: LifePoint<Vec2>[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (!prev || distance(prev.value, p.value) > EPSILON) out.push(p);
  }
  return out;
}

/** Offset direction and length factor at each point: segment normals at the ends, clamped miters inside. */
function offsets(path: readonly Vec2[], miterLimit: number): { dir: Vec2; factor: number }[] {
  const normals = path.slice(1).map((p, i) => perp(normalize(sub(p, path[i]!))));
  return path.map((_, i) => {
    if (i === 0) return { dir: normals[0]!, factor: 1 };
    if (i === path.length - 1) return { dir: normals[i - 1]!, factor: 1 };
    const n0 = normals[i - 1]!;
    const miter = normalize(add(n0, normals[i]!), n0); // a full reversal has no bisector; fall back to n0
    const cos = dot(miter, n0);
    return { dir: miter, factor: cos > EPSILON ? Math.min(1 / cos, miterLimit) : miterLimit };
  });
}

/** Cumulative arc length at each point, normalized so the oldest point is 0 and the newest 1. */
function arcCoordinates(path: readonly Vec2[]): number[] {
  const acc = [0];
  for (let i = 1; i < path.length; i++) acc.push(acc[i - 1]! + distance(path[i - 1]!, path[i]!));
  const total = acc[acc.length - 1]!;
  return acc.map((d) => (total > 0 ? d / total : 0));
}

/** Build a centerline ribbon whose width and alpha follow the style's curves over each point's life. */
export function buildRibbon(points: readonly LifePoint<Vec2>[], style: RibbonStyle): RibbonMesh {
  validateStyle(style);
  const clean = dedupe(points);
  if (clean.length < 2) return EMPTY_MESH;
  const path = clean.map((p) => p.value);
  const dirs = offsets(path, style.miterLimit);
  const us = arcCoordinates(path);

  const n = clean.length;
  const mesh = allocate(n);
  clean.forEach((p, i) => {
    const half = (Math.max(0, style.width * style.widthCurve(p.life)) / 2) * dirs[i]!.factor;
    const offset = scale(dirs[i]!.dir, half);
    writePair(mesh, i, add(p.value, offset), sub(p.value, offset), clamp(style.alphaCurve(p.life), 0, 1), us[i]!);
  });
  return mesh;
}

/**
 * Build a "swoosh" between two swept edges (the classic sword-slash trail).
 * There is no centerline here: each sample already supplies both sides of
 * the strip, so the ribbon is exactly the area the blade passed through.
 */
export function buildSwoosh(points: readonly LifePoint<Edge>[], alphaCurve: Curve): RibbonMesh {
  if (points.length < 2) return EMPTY_MESH;
  const us = arcCoordinates(points.map((p) => p.value.b));
  const mesh = allocate(points.length);
  points.forEach((p, i) => writePair(mesh, i, p.value.a, p.value.b, clamp(alphaCurve(p.life), 0, 1), us[i]!));
  return mesh;
}

interface MutableMesh {
  vertexCount: number;
  positions: Float32Array;
  alphas: Float32Array;
  us: Float32Array;
  indices: Uint16Array;
}

function allocate(pairs: number): MutableMesh {
  const indices = stripIndices(pairs);
  const vertexCount = pairs * 2;
  return {
    vertexCount,
    positions: new Float32Array(vertexCount * 2),
    alphas: new Float32Array(vertexCount),
    us: new Float32Array(vertexCount),
    indices,
  };
}

function writePair(mesh: MutableMesh, i: number, left: Vec2, right: Vec2, alpha: number, u: number): void {
  mesh.positions.set([left.x, left.y, right.x, right.y], i * 4);
  mesh.alphas.set([alpha, alpha], i * 2);
  mesh.us.set([u, u], i * 2);
}
