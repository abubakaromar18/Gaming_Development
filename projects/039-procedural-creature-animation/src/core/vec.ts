/**
 * Small immutable 2D vector helpers. World units are canvas pixels and +y
 * points down the screen, so a positive angle turns clockwise on screen.
 */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export const vec = (x: number, y: number): Vec2 => ({ x, y });
export const ZERO: Vec2 = vec(0, 0);

export const add = (a: Vec2, b: Vec2): Vec2 => vec(a.x + b.x, a.y + b.y);
export const sub = (a: Vec2, b: Vec2): Vec2 => vec(a.x - b.x, a.y - b.y);
export const scale = (a: Vec2, s: number): Vec2 => vec(a.x * s, a.y * s);
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
/** z component of the 3D cross product: which side of `a` the vector `b` lies on. */
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const length = (a: Vec2): number => Math.hypot(a.x, a.y);
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const fromAngle = (angle: number, len = 1): Vec2 => vec(Math.cos(angle) * len, Math.sin(angle) * len);
export const angleOf = (a: Vec2): number => Math.atan2(a.y, a.x);
export const isFiniteVec = (a: Vec2): boolean => Number.isFinite(a.x) && Number.isFinite(a.y);

/** Unit vector in the direction of `a`, or `fallback` when `a` is (nearly) zero. */
export function normalize(a: Vec2, fallback: Vec2 = ZERO): Vec2 {
  const len = length(a);
  return len > 1e-12 ? scale(a, 1 / len) : fallback;
}

/** Mirror `p` across the infinite line through `a` and `b`. */
export function reflectAcrossLine(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const axis = normalize(sub(b, a), vec(1, 0));
  const rel = sub(p, a);
  const along = scale(axis, dot(rel, axis));
  return add(a, sub(scale(along, 2), rel));
}

/** Wrap an angle into [-π, π). */
export function wrapAngle(angle: number): number {
  const turn = Math.PI * 2;
  return angle - turn * Math.floor((angle + Math.PI) / turn);
}

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Move `current` toward `target` by at most `maxDelta`. */
export function approach(current: number, target: number, maxDelta: number): number {
  return current < target ? Math.min(target, current + maxDelta) : Math.max(target, current - maxDelta);
}
