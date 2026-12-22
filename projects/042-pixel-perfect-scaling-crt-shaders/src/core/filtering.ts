/**
 * Sharp-bilinear filtering, one axis at a time.
 *
 * Nearest sampling at a fractional scale makes uneven pixels; plain bilinear
 * makes everything blurry. Sharp bilinear sits between them: inside each
 * source texel the sample position is pinned to the texel centre (so the GPU's
 * bilinear filter returns the pure colour), and only in the last half output
 * pixel on each side of a texel edge does it slide across. The result is a
 * crisp image whose edges are blended over exactly one output pixel, however
 * odd the scale is.
 *
 * This function is the reference for the GLSL `sharpCoord` in render/shaders.ts.
 */

/**
 * Adjusts a texel-space coordinate `t` (texel n spans [n, n+1)) before a
 * linear texture lookup.
 *
 * @param pixelsPerTexel output pixels per source texel along this axis.
 *   Below 1 (minification) it behaves like plain bilinear.
 */
export function sharpBilinearCoord(t: number, pixelsPerTexel: number): number {
  const scale = Math.max(1, pixelsPerTexel);
  const base = Math.floor(t);
  const offset = t - base - 0.5; // −0.5 … 0.5 from the texel centre
  const flat = 0.5 - 0.5 / scale; // half-width of the region that stays pure
  const clamped = Math.min(flat, Math.max(-flat, offset));
  return base + 0.5 + (offset - clamped) * scale;
}

/**
 * Weight of the right-hand (or lower) texel that a bilinear lookup at texel
 * coordinate `t` blends in, as the GPU computes it.
 */
export function linearBlendWeight(t: number): number {
  const s = t - 0.5;
  return s - Math.floor(s);
}
