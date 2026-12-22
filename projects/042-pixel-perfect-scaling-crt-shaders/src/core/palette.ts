/**
 * Indexed colour.
 *
 * The game never draws RGB. It draws palette *indices* (0–255) into an
 * 8-bit framebuffer, and a palette turns indices into colours at the very end,
 * in a shader. That's how the NES, SNES, Amiga and VGA mode 13h worked, and it
 * makes a family of effects nearly free:
 *
 * - **Palette swap:** a different palette recolours the whole screen (night,
 *   a "handheld" four-green look) without touching a pixel.
 * - **Swap tables:** remapping indices while blitting recolours one sprite
 *   (red, blue and green boats from one sprite; a silhouette for a reflection).
 * - **Colour cycling** (cycling.ts) and **per-scanline palettes**
 *   (rasterPalette.ts) animate the picture by changing colours, not pixels.
 */

/** 8-bit sRGB components, 0–255. */
export type Rgb = readonly [number, number, number];

export const MAX_COLORS = 256;
/** Unused palette slots show this, so drawing with an undefined index is obvious. */
export const MISSING_COLOR: Rgb = [255, 0, 255];

export interface Palette {
  readonly name: string;
  readonly colors: readonly Rgb[];
}

export class PaletteError extends Error {
  override readonly name = "PaletteError";
}

const HEX = /^#?([0-9a-f]{6})$/i;

export function parseHex(hex: string): Rgb {
  const m = HEX.exec(hex.trim());
  if (!m) throw new PaletteError(`"${hex}" is not a #rrggbb colour`);
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function checkRgb(c: Rgb, where: string): void {
  if (c.length !== 3 || c.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) {
    throw new PaletteError(`${where} must be three integers 0–255, got [${c.join(", ")}]`);
  }
}

export function rgbPalette(name: string, colors: readonly Rgb[]): Palette {
  if (colors.length < 1 || colors.length > MAX_COLORS) {
    throw new PaletteError(`palette "${name}" needs 1–${MAX_COLORS} colours, got ${colors.length}`);
  }
  colors.forEach((c, i) => checkRgb(c, `palette "${name}" colour ${i}`));
  return { name, colors: colors.map((c) => [c[0], c[1], c[2]] as const) };
}

export function definePalette(name: string, hexes: readonly string[]): Palette {
  return rgbPalette(name, hexes.map(parseHex));
}

/** Perceived brightness 0–1 (Rec. 601 weights, on the gamma-encoded values like old hardware). */
export function luma(c: Rgb): number {
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
}

export function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

export function lerpColors(a: readonly Rgb[], b: readonly Rgb[], t: number): Rgb[] {
  if (a.length !== b.length) {
    throw new PaletteError(`can't blend palettes of ${a.length} and ${b.length} colours`);
  }
  return a.map((c, i) => lerpRgb(c, b[i]!, t));
}

/**
 * Maps each colour to the ramp colour of nearest brightness. This is how a
 * full-colour palette becomes a 4-shade handheld look: the art keeps its
 * light and dark structure but loses its hues.
 */
export function quantizeToRamp(colors: readonly Rgb[], ramp: readonly Rgb[]): Rgb[] {
  if (ramp.length === 0) throw new PaletteError("ramp is empty");
  const rampLuma = ramp.map(luma);
  return colors.map((c) => {
    const l = luma(c);
    let best = 0;
    for (let i = 1; i < ramp.length; i++) {
      if (Math.abs(rampLuma[i]! - l) < Math.abs(rampLuma[best]! - l)) best = i;
    }
    return ramp[best]!;
  });
}

/** Index → index table applied while blitting. Identity except for the given pairs. */
export type SwapTable = Uint8Array;

function checkIndex(i: number, where: string): void {
  if (!Number.isInteger(i) || i < 0 || i >= MAX_COLORS) {
    throw new PaletteError(`${where} must be a palette index 0–255, got ${i}`);
  }
}

export function swapTable(pairs: Iterable<readonly [from: number, to: number]>): SwapTable {
  const table = identitySwap();
  for (const [from, to] of pairs) {
    checkIndex(from, "swap source");
    checkIndex(to, "swap target");
    table[from] = to;
  }
  return table;
}

export function identitySwap(): SwapTable {
  const table = new Uint8Array(MAX_COLORS);
  for (let i = 0; i < MAX_COLORS; i++) table[i] = i;
  return table;
}

/** Every index except 0 (transparent) becomes `target`: a silhouette, shadow or reflection. */
export function silhouetteSwap(target: number): SwapTable {
  checkIndex(target, "silhouette colour");
  const table = new Uint8Array(MAX_COLORS).fill(target);
  table[0] = 0;
  return table;
}
