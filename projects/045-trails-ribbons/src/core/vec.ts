/** Small immutable 2D vector helpers. World units are canvas pixels and +y points down. */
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
export const length = (a: Vec2): number => Math.hypot(a.x, a.y);
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const fromAngle = (angle: number, len = 1): Vec2 => vec(Math.cos(angle) * len, Math.sin(angle) * len);
/** Rotate 90° so that, for a direction pointing right, the result points down (screen space). */
export const perp = (a: Vec2): Vec2 => vec(-a.y, a.x);

/** Unit vector in the direction of `a`, or `fallback` when `a` is (nearly) zero. */
export function normalize(a: Vec2, fallback: Vec2 = ZERO): Vec2 {
  const len = length(a);
  return len > 1e-12 ? scale(a, 1 / len) : fallback;
}

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
