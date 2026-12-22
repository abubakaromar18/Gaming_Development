/**
 * Fitting a low-resolution "virtual screen" into a real window.
 *
 * Pixel art is drawn at a fixed resolution (here 320×180) and has to be
 * enlarged to whatever the player's window is. How it is enlarged decides
 * whether every art pixel stays the same size:
 *
 * - `integer`: the largest whole-number scale that fits, letterboxed. Every
 *   source pixel becomes exactly k×k output pixels. Pixel-perfect, but leaves
 *   borders.
 * - `fit`: the largest scale that fits, whatever the fraction. Fills more of
 *   the window, but with nearest sampling some columns end up one output
 *   pixel wider than others ("uneven pixels").
 * - `sharp`: the same rectangle as `fit`, drawn with sharp-bilinear filtering
 *   (see filtering.ts) so the uneven edges become a one-pixel blend.
 * - `stretch`: fill the whole window, ignoring aspect ratio.
 *
 * All sizes here are in device pixels. The caller converts CSS pixels using
 * the device pixel ratio; otherwise a 2× display would undo all of this.
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type ScaleMode = "integer" | "sharp" | "fit" | "stretch";
export const SCALE_MODES: readonly ScaleMode[] = ["integer", "sharp", "fit", "stretch"];

/** Where the virtual screen lands in the output, top-left origin, whole device pixels. */
export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Output pixels per source pixel. */
  readonly scaleX: number;
  readonly scaleY: number;
  /** Both scales are whole numbers, so every source pixel covers the same output block. */
  readonly integer: boolean;
}

export interface ScaleOptions {
  /**
   * Width ÷ height of one source pixel. 1 is square. Old consoles and DOS
   * modes drew non-square pixels: 320×200 shown on a 4:3 tube is 1.2.
   */
  readonly pixelAspect?: number;
  /** How far an integer kx:ky pair may stray from `pixelAspect` (relative). */
  readonly aspectTolerance?: number;
}

export class ScalingError extends RangeError {
  override readonly name = "ScalingError";
}

function checkSize(size: Size, label: string): void {
  const { width, height } = size;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new ScalingError(`${label} must be positive whole pixels, got ${width}×${height}`);
  }
}

function checkAspect(pixelAspect: number): void {
  if (!Number.isFinite(pixelAspect) || pixelAspect <= 0) {
    throw new ScalingError(`pixelAspect must be a positive number, got ${pixelAspect}`);
  }
}

/** Centres a width×height rectangle in the output. */
function place(source: Size, output: Size, width: number, height: number): Viewport {
  const scaleX = width / source.width;
  const scaleY = height / source.height;
  return {
    x: Math.floor((output.width - width) / 2),
    y: Math.floor((output.height - height) / 2),
    width,
    height,
    scaleX,
    scaleY,
    integer: Number.isInteger(scaleX) && Number.isInteger(scaleY),
  };
}

function fitViewport(source: Size, output: Size, pixelAspect: number): Viewport {
  const contentWidth = source.width * pixelAspect;
  const scale = Math.min(output.width / contentWidth, output.height / source.height);
  const width = Math.min(output.width, Math.max(1, Math.round(contentWidth * scale)));
  const height = Math.min(output.height, Math.max(1, Math.round(source.height * scale)));
  return place(source, output, width, height);
}

export interface IntegerScale {
  readonly kx: number;
  readonly ky: number;
  /** |(kx / ky) / pixelAspect − 1|: 0 means the pixel shape is exact. */
  readonly aspectError: number;
}

/**
 * Picks whole-number scales kx, ky for a source of the given pixel aspect.
 *
 * With square pixels this is just k = floor(min(W/w, H/h)). With non-square
 * pixels both axes must still be whole numbers, so the best pair is a search:
 * among pairs whose shape is within `tolerance` of the requested aspect,
 * take the largest; if none is close enough (tiny windows), take the closest
 * shape. Returns null when the output can't hold even a 1× copy.
 */
export function chooseIntegerScale(
  source: Size,
  output: Size,
  pixelAspect = 1,
  tolerance = 0.02,
): IntegerScale | null {
  checkSize(source, "source");
  checkSize(output, "output");
  checkAspect(pixelAspect);
  const maxX = Math.floor(output.width / source.width);
  const maxY = Math.floor(output.height / source.height);
  if (maxX < 1 || maxY < 1) return null;

  let best: IntegerScale | null = null;
  let bestArea = 0;
  for (let ky = 1; ky <= maxY; ky++) {
    // The closest kx for this ky is one of the two whole numbers around ky × aspect.
    const ideal = ky * pixelAspect;
    for (const raw of [Math.floor(ideal), Math.ceil(ideal)]) {
      const kx = Math.min(maxX, Math.max(1, raw));
      const aspectError = Math.abs(kx / ideal - 1);
      const area = kx * ky;
      if (best === null) {
        best = { kx, ky, aspectError };
        bestArea = area;
        continue;
      }
      const ok = aspectError <= tolerance;
      const bestOk = best.aspectError <= tolerance;
      const better = ok !== bestOk
        ? ok
        : ok
          ? area > bestArea || (area === bestArea && aspectError < best.aspectError)
          : aspectError < best.aspectError || (aspectError === best.aspectError && area > bestArea);
      if (better) {
        best = { kx, ky, aspectError };
        bestArea = area;
      }
    }
  }
  return best;
}

/**
 * Where the virtual screen goes for a scale mode. `integer` falls back to
 * `fit` (and reports `integer: false`) when the window is smaller than 1×.
 */
export function computeViewport(
  mode: ScaleMode,
  source: Size,
  output: Size,
  options: ScaleOptions = {},
): Viewport {
  checkSize(source, "source");
  checkSize(output, "output");
  const pixelAspect = options.pixelAspect ?? 1;
  checkAspect(pixelAspect);
  switch (mode) {
    case "stretch":
      return place(source, output, output.width, output.height);
    case "fit":
    case "sharp":
      return fitViewport(source, output, pixelAspect);
    case "integer": {
      const k = chooseIntegerScale(source, output, pixelAspect, options.aspectTolerance);
      return k
        ? place(source, output, source.width * k.kx, source.height * k.ky)
        : fitViewport(source, output, pixelAspect);
    }
  }
}

/**
 * With nearest-neighbour sampling, how many output pixels each source pixel
 * gets along one axis. Returns the distinct widths, ascending: `[4]` means
 * perfectly even, `[4, 5]` means some art pixels are 25% fatter than others.
 */
export function nearestSpanWidths(outputLength: number, sourceLength: number): readonly number[] {
  if (!Number.isInteger(outputLength) || !Number.isInteger(sourceLength) || outputLength < 1 || sourceLength < 1) {
    throw new ScalingError(`lengths must be positive integers, got ${outputLength} and ${sourceLength}`);
  }
  const counts = new Uint32Array(sourceLength);
  for (let i = 0; i < outputLength; i++) {
    // The sample point of output pixel i is its centre, as on the GPU.
    counts[Math.floor(((i + 0.5) * sourceLength) / outputLength)]! += 1;
  }
  return [...new Set(counts)].sort((a, b) => a - b);
}

/** Maps a device-pixel position in the output to a source pixel, or null if it's in the letterbox. */
export function screenToVirtual(
  viewport: Viewport,
  source: Size,
  px: number,
  py: number,
): { x: number; y: number } | null {
  const u = (px - viewport.x) / viewport.width;
  const v = (py - viewport.y) / viewport.height;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
  return { x: Math.floor(u * source.width), y: Math.floor(v * source.height) };
}

/** CSS pixels to whole device pixels, never below one. */
export function deviceSize(cssWidth: number, cssHeight: number, devicePixelRatio: number): Size {
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return {
    width: Math.max(1, Math.round(cssWidth * ratio)),
    height: Math.max(1, Math.round(cssHeight * ratio)),
  };
}
