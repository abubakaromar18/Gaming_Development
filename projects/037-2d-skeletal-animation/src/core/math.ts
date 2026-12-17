/**
 * 2D math shared by the runtime.
 *
 * Matrices are stored as six consecutive floats in a Float64Array, so a whole
 * skeleton's transforms live in one flat buffer. Layout at offset `o`:
 *
 *   | a  c  tx |      x' = a*x + c*y + tx
 *   | b  d  ty |      y' = b*x + d*y + ty
 *
 * The core is y-up with counter-clockwise angles in radians. Only the view
 * knows that canvas y points down.
 */
export interface Vec2 {
  x: number;
  y: number;
}

/** Floats per matrix. */
export const MAT = 6;

const TAU = Math.PI * 2;
const SINGULAR_EPSILON = 1e-10;

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** Wraps an angle into [-PI, PI). */
export function wrapAngle(rad: number): number {
  return rad - TAU * Math.floor((rad + Math.PI) / TAU);
}

export function matrices(count: number): Float64Array {
  return new Float64Array(count * MAT);
}

/** Writes translate * rotate * scale at matrix index `i`. */
export function setTransform(
  out: Float64Array,
  i: number,
  x: number,
  y: number,
  rotation: number,
  scaleX: number,
  scaleY: number,
): void {
  const o = i * MAT;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  out[o] = cos * scaleX;
  out[o + 1] = sin * scaleX;
  out[o + 2] = -sin * scaleY;
  out[o + 3] = cos * scaleY;
  out[o + 4] = x;
  out[o + 5] = y;
}

/** out[oi] = a[ai] * b[bi]. Safe when `out` aliases either input. */
export function multiply(
  out: Float64Array,
  oi: number,
  a: Float64Array,
  ai: number,
  b: Float64Array,
  bi: number,
): void {
  const o = oi * MAT;
  const p = ai * MAT;
  const q = bi * MAT;
  const a0 = a[p]!, a1 = a[p + 1]!, a2 = a[p + 2]!, a3 = a[p + 3]!, a4 = a[p + 4]!, a5 = a[p + 5]!;
  const b0 = b[q]!, b1 = b[q + 1]!, b2 = b[q + 2]!, b3 = b[q + 3]!, b4 = b[q + 4]!, b5 = b[q + 5]!;
  out[o] = a0 * b0 + a2 * b1;
  out[o + 1] = a1 * b0 + a3 * b1;
  out[o + 2] = a0 * b2 + a2 * b3;
  out[o + 3] = a1 * b2 + a3 * b3;
  out[o + 4] = a0 * b4 + a2 * b5 + a4;
  out[o + 5] = a1 * b4 + a3 * b5 + a5;
}

/**
 * Writes the inverse of m[mi] to out[oi]. Returns false, leaving `out`
 * untouched, when the matrix is singular (a bone scaled to nothing).
 */
export function invert(out: Float64Array, oi: number, m: Float64Array, mi: number): boolean {
  const p = mi * MAT;
  const a = m[p]!, b = m[p + 1]!, c = m[p + 2]!, d = m[p + 3]!, tx = m[p + 4]!, ty = m[p + 5]!;
  const det = a * d - b * c;
  if (Math.abs(det) < SINGULAR_EPSILON) return false;
  const o = oi * MAT;
  out[o] = d / det;
  out[o + 1] = -b / det;
  out[o + 2] = -c / det;
  out[o + 3] = a / det;
  out[o + 4] = (c * ty - d * tx) / det;
  out[o + 5] = (b * tx - a * ty) / det;
  return true;
}

export function transformPoint(m: Float64Array, i: number, x: number, y: number): Vec2 {
  const o = i * MAT;
  return {
    x: m[o]! * x + m[o + 2]! * y + m[o + 4]!,
    y: m[o + 1]! * x + m[o + 3]! * y + m[o + 5]!,
  };
}
