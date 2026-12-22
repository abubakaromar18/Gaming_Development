import { PaletteError, lerpRgb, type Rgb } from "./palette";

/**
 * Colour cycling: rotate a run of palette entries over time.
 *
 * Pixels drawn with indices start…end never change, but the colours behind
 * those indices shift one slot every 1/rate seconds, so stripes appear to flow.
 * Water, waterfalls, lava, conveyor belts and blinking lights in 8- and 16-bit
 * games were often done this way, because rewriting a few palette registers
 * per frame was far cheaper than redrawing pixels. With `blend` the colours
 * crossfade between steps instead of snapping (as in Mark Ferrari's famous
 * cycling scenes), which makes slow cycles look smooth.
 */
export interface CycleRange {
  /** First index in the run. */
  readonly start: number;
  /** Last index, inclusive. */
  readonly end: number;
  /** Slots per second. Negative reverses the direction. */
  readonly rate: number;
  readonly blend?: boolean;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Throws if a range is malformed, out of the palette, or overlaps another. */
export function validateCycles(ranges: readonly CycleRange[], paletteSize: number): void {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  sorted.forEach((r, i) => {
    if (!Number.isInteger(r.start) || !Number.isInteger(r.end) || r.start < 0 || r.end >= paletteSize || r.end <= r.start) {
      throw new PaletteError(`cycle ${r.start}–${r.end} must be two or more indices inside a ${paletteSize}-colour palette`);
    }
    if (!Number.isFinite(r.rate)) throw new PaletteError(`cycle ${r.start}–${r.end} has rate ${r.rate}`);
    const prev = sorted[i - 1];
    if (prev && prev.end >= r.start) {
      throw new PaletteError(`cycles ${prev.start}–${prev.end} and ${r.start}–${r.end} overlap`);
    }
  });
}

/**
 * The palette at `time` seconds. Pure: the same time always gives the same
 * colours, so cycling stays in step with replays and paused games.
 */
export function cycleColors(colors: readonly Rgb[], ranges: readonly CycleRange[], time: number): Rgb[] {
  const out = colors.slice();
  for (const r of ranges) {
    const length = r.end - r.start + 1;
    const phase = time * r.rate;
    const steps = Math.floor(phase);
    const frac = phase - steps;
    for (let i = 0; i < length; i++) {
      const current = colors[r.start + mod(i - steps, length)]!;
      out[r.start + i] = r.blend
        ? lerpRgb(current, colors[r.start + mod(i - steps - 1, length)]!, frac)
        : current;
    }
  }
  return out;
}
