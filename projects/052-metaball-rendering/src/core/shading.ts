import { Ramp, lerpRgb, type Rgb } from "./color";
import type { FieldSample } from "./field";

/**
 * CPU reference for the fragment shading. The GLSL in render/shaders.ts is a
 * line-by-line port that takes its constants from here, so every visual rule
 * (anti-aliasing width, bevel, highlight, halo) is unit-tested without a GPU.
 */

export const STYLE_NAMES = ["lava", "toon", "field"] as const;
export type StyleName = (typeof STYLE_NAMES)[number];

export function isStyleName(name: string): name is StyleName {
  return (STYLE_NAMES as readonly string[]).includes(name);
}

export const SHADING = {
  /** World-space depth over which the surface normal turns from sideways (rim) to facing the viewer. */
  bevel: 0.45,
  /**
   * Smallest gradient (per world unit, as a multiple of the threshold) used
   * to turn field values into distances. Where two blobs pinch together the
   * gradient passes through zero at a saddle; without a floor the distance
   * estimate explodes there and the normal points at random, which shows
   * as sparkling pixels in the neck.
   */
  gradientFloor: 0.6,
  /** Light direction in screen space: x right, y down, z toward the viewer (normalised below). */
  light: normalize3([-0.45, -0.6, 0.66]),
  ambient: 0.28,
  specular: 0.55,
  shininess: 36,
  /** The halo starts at (1 − glowRange) · threshold and brightens toward the surface. */
  glowRange: 0.45,
  glowStrength: 0.35,
  /** Toon outline thickness in device pixels. */
  outlinePx: 2.5,
  /** Field style draws an iso line every bandStep · threshold. */
  bandStep: 0.25,
  gamma: 2.2,
} as const;

/** Heat-map ramp for the field debug view: 0 → threshold → 2·threshold. */
export const HEAT_RAMP = new Ramp([
  { at: 0, color: [0.01, 0.01, 0.04] },
  { at: 0.25, color: [0.05, 0.1, 0.45] },
  { at: 0.5, color: [0.1, 0.65, 0.55] },
  { at: 0.75, color: [0.95, 0.8, 0.15] },
  { at: 1, color: [1.0, 0.25, 0.1] },
]);

export interface ShadeParams {
  readonly style: StyleName;
  readonly threshold: number;
  /** Size of one device pixel in world units: how wide the anti-aliased edge is. */
  readonly pixelSize: number;
  readonly background: Rgb;
}

type Vec3 = readonly [number, number, number];

function normalize3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** |∇F|, floored near saddle points (see SHADING.gradientFloor). */
export function gradientLength(gx: number, gy: number, threshold: number): number {
  return Math.max(Math.hypot(gx, gy), SHADING.gradientFloor * threshold);
}

/**
 * First-order distance to the iso-surface, positive inside: (F − T) / |∇F|.
 * Exact at the surface and accurate nearby, which is all anti-aliasing needs.
 * It is what turns a hard threshold into an edge that is one pixel soft at
 * any zoom, with no supersampling.
 */
export function signedDistance(value: number, gx: number, gy: number, threshold: number): number {
  return (value - threshold) / gradientLength(gx, gy, threshold);
}

/** Fraction of a pixel covered by the surface, from its signed distance. */
export function coverage(distance: number, pixelSize: number): number {
  return clamp01(0.5 + distance / pixelSize);
}

/**
 * A normal that makes a flat 2D blob look like a rounded bead. At the rim the
 * normal points straight outward (−∇F), and it tilts toward the viewer over
 * `bevel` world units of depth, so every kernel gets the same profile. In a
 * flat saddle (gradient below the floor) it leans toward the viewer.
 */
export function surfaceNormal(gx: number, gy: number, distance: number, threshold: number): Vec3 {
  const len = gradientLength(gx, gy, threshold);
  const edge = 1 - clamp01(distance / SHADING.bevel);
  const nx = (-gx / len) * edge;
  const ny = (-gy / len) * edge;
  return [nx, ny, Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

const HALF_VECTOR = normalize3([SHADING.light[0], SHADING.light[1], SHADING.light[2] + 1]);

/** Linear-light colour of one pixel. */
export function shade(sample: FieldSample, p: ShadeParams): Rgb {
  const { value, gx, gy, color } = sample;
  const sd = signedDistance(value, gx, gy, p.threshold);
  const cov = coverage(sd, p.pixelSize);
  const n = surfaceNormal(gx, gy, sd, p.threshold);
  const nh = Math.max(dot3(n, HALF_VECTOR), 0);

  switch (p.style) {
    case "lava": {
      const diffuse = Math.max(dot3(n, SHADING.light), 0);
      const spec = SHADING.specular * Math.pow(nh, SHADING.shininess);
      const lit = SHADING.ambient + (1 - SHADING.ambient) * diffuse;
      const surface: Rgb = [color[0] * lit + spec, color[1] * lit + spec, color[2] * lit + spec];
      const glow = SHADING.glowStrength * smoothstep((1 - SHADING.glowRange) * p.threshold, p.threshold, value);
      const halo: Rgb = [p.background[0] + color[0] * glow, p.background[1] + color[1] * glow, p.background[2] + color[2] * glow];
      return lerpRgb(halo, surface, cov);
    }
    case "toon": {
      const inner = clamp01(sd / p.pixelSize - SHADING.outlinePx + 0.5);
      const ink: Rgb = [color[0] * 0.15, color[1] * 0.15, color[2] * 0.15];
      const highlight = nh > 0.93 ? 0.45 : 0;
      const fill: Rgb = [color[0] + highlight, color[1] + highlight, color[2] + highlight];
      return lerpRgb(p.background, lerpRgb(ink, fill, inner), cov);
    }
    case "field": {
      const heat = HEAT_RAMP.at(clamp01(value / (2 * p.threshold)));
      // Iso lines every bandStep · threshold up to the top of the heat ramp.
      // They use the raw gradient: a debug view should show the true field.
      const step = SHADING.bandStep * p.threshold;
      const f = value / step - Math.floor(value / step);
      const bandPx = (Math.min(f, 1 - f) * step) / Math.max(Math.hypot(gx, gy), 1e-9) / p.pixelSize;
      const band = value > 0 && value < 2 * p.threshold ? 0.35 * clamp01(1 - bandPx) : 0;
      const surfaceLine = clamp01(1.5 - Math.abs(sd) / p.pixelSize);
      const banded = lerpRgb(heat, [1, 1, 1], band);
      return lerpRgb(banded, [1, 1, 1], surfaceLine);
    }
  }
}

/** Linear light to display (gamma-encoded) values, as the last line of the shader does. */
export function encodeGamma(c: Rgb): Rgb {
  const e = 1 / SHADING.gamma;
  return [Math.pow(clamp01(c[0]), e), Math.pow(clamp01(c[1]), e), Math.pow(clamp01(c[2]), e)];
}
