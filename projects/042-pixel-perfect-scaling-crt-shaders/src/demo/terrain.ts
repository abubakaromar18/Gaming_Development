import type { Rng } from "../core";

/**
 * A 1D midpoint-displacement ridgeline, normalised to 0–1.
 *
 * Start with two random endpoints; repeatedly set each midpoint to the average
 * of its neighbours plus a random offset whose size shrinks by `roughness`
 * per level. Low roughness gives rolling hills, high gives jagged peaks.
 */
export function ridgeline(length: number, rng: Rng, roughness: number): Float64Array {
  if (!Number.isInteger(length) || length < 2) throw new RangeError(`ridgeline length must be ≥ 2, got ${length}`);
  if (!(roughness > 0 && roughness < 1)) throw new RangeError(`roughness must be in (0, 1), got ${roughness}`);
  let size = 1;
  while (size < length - 1) size *= 2;
  const h = new Float64Array(size + 1);
  h[0] = rng.next();
  h[size] = rng.next();
  let amplitude = 0.5;
  for (let step = size; step > 1; step /= 2, amplitude *= roughness) {
    for (let i = step / 2; i < size; i += step) {
      h[i] = (h[i - step / 2]! + h[i + step / 2]!) / 2 + rng.range(-amplitude, amplitude);
    }
  }
  const out = h.slice(0, length);
  let min = Infinity;
  let max = -Infinity;
  for (const v of out) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const span = max - min || 1;
  return out.map((v) => (v - min) / span);
}
