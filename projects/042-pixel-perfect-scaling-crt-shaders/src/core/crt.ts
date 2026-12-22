import { sharpBilinearCoord } from "./filtering";
import type { Rgb } from "./palette";

/**
 * CRT emulation: settings, presets, and the reference maths for the shader.
 *
 * Pixel art from the 1980s and 90s was drawn for tubes, not LCDs. On a tube
 * each row was a glowing beam with dark gaps between rows (scanlines), bright
 * rows bloomed wider than dark ones, the glass was curved, the image fell off
 * toward the corners, and the phosphors sat behind a mask of red, green and
 * blue stripes or slots. Artists leaned on that blur: dithering blended into
 * new shades and hard edges softened. A CRT shader puts those properties back.
 *
 * Every function below is mirrored line for line by the GLSL in
 * render/shaders.ts, which imports the constants from here. `shadeCrt` runs
 * the whole pipeline for one output pixel on the CPU; it is the specification
 * the tests check, and the shader is its port.
 */

export type MaskKind = "none" | "aperture" | "slot";
export const MASK_KINDS: readonly MaskKind[] = ["none", "aperture", "slot"];

export interface CrtSettings {
  readonly enabled: boolean;
  /** Barrel distortion strength; 0 is a flat screen. */
  readonly curvature: number;
  /** 0 = solid rows, 1 = full Gaussian beams with dark gaps between them. */
  readonly scanlines: number;
  readonly mask: MaskKind;
  /** How dark the off-colour phosphors are, 0–1. */
  readonly maskStrength: number;
  readonly vignette: number;
  /** Horizontal light bleed from bright pixels. */
  readonly glow: number;
  /** Makes up for the light lost to scanline gaps and the mask. */
  readonly brightness: number;
}

type NumericKey = "curvature" | "scanlines" | "maskStrength" | "vignette" | "glow" | "brightness";

export const CRT_LIMITS: Readonly<Record<NumericKey, readonly [min: number, max: number]>> = {
  curvature: [0, 0.3],
  scanlines: [0, 1],
  maskStrength: [0, 1],
  vignette: [0, 1],
  glow: [0, 1],
  brightness: [0.5, 2.5],
};

export type CrtPresetName = "off" | "consumer" | "monitor" | "arcade";
export const CRT_PRESET_NAMES: readonly CrtPresetName[] = ["off", "consumer", "monitor", "arcade"];

export const CRT_PRESETS: Readonly<Record<CrtPresetName, CrtSettings>> = {
  off: { enabled: false, curvature: 0, scanlines: 0, mask: "none", maskStrength: 0, vignette: 0, glow: 0, brightness: 1 },
  /** A living-room TV: curved, slot mask, soft glow. */
  consumer: { enabled: true, curvature: 0.08, scanlines: 0.6, mask: "slot", maskStrength: 0.3, vignette: 0.35, glow: 0.3, brightness: 1.45 },
  /** A flat-ish studio monitor: sharp, strong scanlines, fine aperture grille. */
  monitor: { enabled: true, curvature: 0.02, scanlines: 0.9, mask: "aperture", maskStrength: 0.2, vignette: 0.1, glow: 0.1, brightness: 1.6 },
  /** An arcade cabinet: deep curve, heavy mask, lots of bloom. */
  arcade: { enabled: true, curvature: 0.14, scanlines: 0.75, mask: "aperture", maskStrength: 0.45, vignette: 0.45, glow: 0.45, brightness: 1.75 },
};

export class CrtSettingsError extends Error {
  override readonly name = "CrtSettingsError";
}

/**
 * Parses untrusted settings (a JSON blob, URL options) over a base preset.
 * Unknown keys, wrong types and out-of-range numbers are errors that name the
 * field, rather than being clamped silently.
 */
export function parseCrtSettings(input: unknown, base: CrtSettings = CRT_PRESETS.off): CrtSettings {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new CrtSettingsError("CRT settings must be an object");
  }
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(input)) {
    if (key === "enabled") {
      if (typeof value !== "boolean") throw new CrtSettingsError("enabled must be true or false");
    } else if (key === "mask") {
      if (!MASK_KINDS.includes(value as MaskKind)) {
        throw new CrtSettingsError(`mask must be one of ${MASK_KINDS.join(", ")}, got ${String(value)}`);
      }
    } else if (key in CRT_LIMITS) {
      const [min, max] = CRT_LIMITS[key as NumericKey];
      if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
        throw new CrtSettingsError(`${key} must be a number from ${min} to ${max}, got ${String(value)}`);
      }
    } else {
      throw new CrtSettingsError(`unknown CRT setting "${key}"`);
    }
    out[key] = value;
  }
  return out as unknown as CrtSettings;
}

// --- shared constants (interpolated into the GLSL) ---------------------------

/** Display gamma. Beams and glow are summed in linear light, as real phosphor light adds. */
export const GAMMA = 2.2;
/** Beam width (σ, in source rows) for black and for full-white rows: bright lines bloom. */
export const BEAM_SIGMA_DARK = 0.22;
export const BEAM_SIGMA_BRIGHT = 0.4;
/** Horizontal glow kernel, in source texels centred on the sample. */
export const GLOW_TAPS: readonly number[] = [1, 2, 3, 2, 1];
export const GLOW_GAIN = 0.35;

export type Color = readonly [number, number, number];

/**
 * Barrel distortion: maps a point on the output (0–1, top-left origin) to the
 * point of the source picture it shows. The divisor keeps the edge midpoints
 * fixed, so the picture bulges past the corners, which come out black and
 * rounded like a real tube.
 */
export function barrel(u: number, v: number, curvature: number): [number, number] {
  const cx = u * 2 - 1;
  const cy = v * 2 - 1;
  const f = (1 + curvature * (cx * cx + cy * cy)) / (1 + curvature);
  return [(cx * f + 1) / 2, (cy * f + 1) / 2];
}

/**
 * How much of a source row's light reaches a point `distance` rows from the
 * row's centre. At intensity 0 it's a hard box (each row fills its own band);
 * at 1 it's a Gaussian beam, wider for brighter rows.
 */
export function beamWeight(distance: number, luminance: number, intensity: number): number {
  const nearest = distance >= -0.5 && distance < 0.5 ? 1 : 0;
  const l = Math.min(1, Math.max(0, luminance));
  const sigma = BEAM_SIGMA_DARK + (BEAM_SIGMA_BRIGHT - BEAM_SIGMA_DARK) * l;
  const z = distance / sigma;
  const gaussian = Math.exp(-0.5 * z * z);
  return nearest + (gaussian - nearest) * intensity;
}

/**
 * Phosphor mask multiplier for an output pixel. An aperture grille is
 * repeating R, G, B columns; a slot mask adds a dark gap every fourth row,
 * staggered by two rows on alternate triads like a brick wall.
 */
export function maskWeights(kind: MaskKind, x: number, y: number, strength: number): Color {
  if (kind === "none" || strength === 0) return [1, 1, 1];
  const dim = 1 - strength;
  if (kind === "slot") {
    const offset = Math.floor(x / 3) % 2 === 1 ? 2 : 0;
    if ((y + offset) % 4 === 0) return [dim, dim, dim];
  }
  const phase = x % 3;
  return [phase === 0 ? 1 : dim, phase === 1 ? 1 : dim, phase === 2 ? 1 : dim];
}

/** Darkening toward the edges: 1 in the centre, falling off to the corners. */
export function vignetteFactor(u: number, v: number, strength: number): number {
  const f = Math.max(0, 16 * u * v * (1 - u) * (1 - v));
  return 1 - strength * (1 - f ** 0.25);
}

export const toLinear = (c: number): number => c ** GAMMA;
export const toDisplay = (c: number): number => c ** (1 / GAMMA);

/** Per-channel luminance for linear colours. */
const linearLuma = (c: Color): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Read access to the low-res source picture; coordinates outside are clamped. */
export interface Texels {
  readonly width: number;
  readonly height: number;
  texel(x: number, y: number): Rgb;
}

function fetchLinear(src: Texels, x: number, y: number): Color {
  const c = src.texel(Math.min(src.width - 1, Math.max(0, x)), Math.min(src.height - 1, Math.max(0, y)));
  return [toLinear(c[0] / 255), toLinear(c[1] / 255), toLinear(c[2] / 255)];
}

/** One source row sampled at a texel-space x, blending neighbours like GL_LINEAR. */
function sampleRow(src: Texels, row: number, x: number): Color {
  const left = Math.floor(x - 0.5);
  const t = x - 0.5 - left;
  const a = fetchLinear(src, left, row);
  const b = fetchLinear(src, left + 1, row);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * The colour of output pixel (px, py) inside a viewW×viewH viewport, with
 * 0–1 sRGB channels. Steps, in the shader's order:
 *
 * 1. curve the screen; outside the curved picture is black
 * 2. sample horizontally with sharp bilinear, so columns stay crisp
 * 3. sum the two nearest rows' beams, each weighted by its distance and brightness
 * 4. add horizontal glow from the nearest row
 * 5. multiply by the phosphor mask, brightness and vignette, then re-encode gamma
 */
export function shadeCrt(src: Texels, s: CrtSettings, px: number, py: number, viewW: number, viewH: number): Color {
  const u = (px + 0.5) / viewW;
  const v = (py + 0.5) / viewH;
  const [su, sv] = barrel(u, v, s.curvature);
  if (su < 0 || su > 1 || sv < 0 || sv > 1) return [0, 0, 0];

  const sx = su * src.width;
  const sy = sv * src.height;
  const x = sharpBilinearCoord(sx, viewW / src.width);

  const acc = [0, 0, 0];
  const rowA = Math.floor(sy - 0.5);
  for (const row of [rowA, rowA + 1]) {
    const c = sampleRow(src, row, x);
    const w = beamWeight(sy - (row + 0.5), linearLuma(c), s.scanlines);
    for (let i = 0; i < 3; i++) acc[i]! += c[i]! * w;
  }

  if (s.glow > 0) {
    const row = Math.floor(sy);
    const centre = Math.floor(sx);
    const half = (GLOW_TAPS.length - 1) / 2;
    const total = GLOW_TAPS.reduce((a, b) => a + b, 0);
    GLOW_TAPS.forEach((w, k) => {
      const c = fetchLinear(src, centre + k - half, row);
      for (let i = 0; i < 3; i++) acc[i]! += (c[i]! * w * s.glow * GLOW_GAIN) / total;
    });
  }

  const mask = maskWeights(s.mask, px, py, s.maskStrength);
  const gain = s.brightness * vignetteFactor(u, v, s.vignette);
  const channel = (i: number): number => toDisplay(Math.min(1, Math.max(0, acc[i]! * mask[i]! * gain)));
  return [channel(0), channel(1), channel(2)];
}
