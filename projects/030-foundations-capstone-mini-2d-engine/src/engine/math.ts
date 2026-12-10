/**
 * Small 2D math helpers, including the toroidal ("wrap-around") geometry that
 * arcade games such as Asteroids use: leaving one edge re-enters the opposite
 * edge, so distances must be measured the short way around.
 */
export interface Vec {
  readonly x: number;
  readonly y: number;
}

/** Wrap a coordinate into [0, size). */
export function wrap(value: number, size: number): number {
  const r = value % size;
  return r < 0 ? r + size : r;
}

/** Shortest signed offset from `a` to `b` on a ring of length `size`. */
export function wrappedDelta(a: number, b: number, size: number): number {
  let d = (b - a) % size;
  if (d > size / 2) d -= size;
  else if (d < -size / 2) d += size;
  return d;
}

/** Squared distance between two points on a torus of `width` × `height`. */
export function wrappedDistanceSq(ax: number, ay: number, bx: number, by: number, width: number, height: number): number {
  const dx = wrappedDelta(ax, bx, width);
  const dy = wrappedDelta(ay, by, height);
  return dx * dx + dy * dy;
}

/**
 * Interpolate a wrapped coordinate for rendering. If the object crossed an
 * edge during the last step, blending would smear it across the screen, so we
 * snap to the current value instead.
 */
export function lerpWrapped(prev: number, curr: number, alpha: number, size: number): number {
  if (Math.abs(curr - prev) > size / 2) return curr;
  return prev + (curr - prev) * alpha;
}

/** Interpolate an angle along the shortest arc. */
export function lerpAngle(prev: number, curr: number, alpha: number): number {
  return prev + wrappedDelta(prev, curr, Math.PI * 2) * alpha;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}
