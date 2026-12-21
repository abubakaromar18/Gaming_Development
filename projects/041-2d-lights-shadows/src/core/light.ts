import { clamp, distanceSq, smoothstep, vec, type Vec2 } from "./math";

export type Rgb = readonly [number, number, number];

/** Narrows a point light into a spotlight. Angles are half-angles in radians. */
export interface SpotCone {
  /** Facing, as a `Math.atan2` angle. */
  readonly direction: number;
  /** Full brightness inside this half-angle. */
  readonly innerAngle: number;
  /** Dark beyond this half-angle; smooth in between. */
  readonly outerAngle: number;
}

export interface Light {
  readonly position: Vec2;
  /** Distance at which the light reaches zero. */
  readonly radius: number;
  readonly color: Rgb;
  readonly intensity: number;
  /**
   * Radius of the emitting disc. 0 gives hard shadows; larger values blur the
   * shadow edge into a penumbra (see `softSampleOffsets`).
   */
  readonly softRadius: number;
  readonly cone: SpotCone | null;
}

export class LightError extends Error {
  override readonly name = "LightError";
}

export function validateLight(light: Light): Light {
  const fail = (msg: string): never => {
    throw new LightError(msg);
  };
  if (!Number.isFinite(light.position.x) || !Number.isFinite(light.position.y)) fail("position must be finite");
  if (!(light.radius > 0)) fail(`radius must be positive, got ${light.radius}`);
  if (!(light.intensity >= 0)) fail(`intensity must be non-negative, got ${light.intensity}`);
  if (!(light.softRadius >= 0 && light.softRadius < light.radius)) {
    fail(`softRadius must be in [0, radius), got ${light.softRadius}`);
  }
  if (light.color.some((c) => !(c >= 0))) fail("color channels must be non-negative");
  const cone = light.cone;
  if (cone && !(cone.innerAngle >= 0 && cone.innerAngle < cone.outerAngle && cone.outerAngle <= Math.PI)) {
    fail(`cone needs 0 ≤ inner < outer ≤ π, got ${cone.innerAngle} and ${cone.outerAngle}`);
  }
  return light;
}

/**
 * Brightness factor in [0, 1] of `light` at `p`, ignoring shadows.
 *
 * Radial falloff is (1 − d²/r²)²: smooth, exactly zero at the radius, so a light
 * never needs geometry past it. The spot term is a smoothstep between the cone's
 * outer and inner cosines. The light fragment shader computes the same formula;
 * keep them in step.
 */
export function attenuation(light: Light, p: Vec2): number {
  const r2 = light.radius * light.radius;
  const d2 = distanceSq(light.position, p);
  if (d2 >= r2) return 0;
  const k = 1 - d2 / r2;
  const radial = k * k;
  const cone = light.cone;
  if (!cone || d2 === 0) return radial;
  const d = Math.sqrt(d2);
  const cosAngle =
    ((p.x - light.position.x) * Math.cos(cone.direction) + (p.y - light.position.y) * Math.sin(cone.direction)) / d;
  return radial * smoothstep(Math.cos(cone.outerAngle), Math.cos(cone.innerAngle), clamp(cosAngle, -1, 1));
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Sample positions over the emitting disc, as offsets from the light's centre.
 *
 * A real lamp has size, so a point near a shadow edge sees part of it: that is
 * the penumbra. Rendering the light from several points on its disc, each at
 * 1/n brightness, and adding them up approximates it. The points follow a Vogel
 * spiral (golden-angle steps, √i radius), which covers a disc evenly for any n
 * with no randomness, so the penumbra is stable from frame to frame.
 */
export function softSampleOffsets(count: number, radius: number): Vec2[] {
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`sample count must be a positive integer, got ${count}`);
  if (count === 1 || radius === 0) return [vec(0, 0)];
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const r = radius * Math.sqrt((i + 0.5) / count);
    const a = i * GOLDEN_ANGLE;
    out.push(vec(Math.cos(a) * r, Math.sin(a) * r));
  }
  return out;
}
