/** Linear-light RGB, each channel in [0, 1]. */
export type Rgb = readonly [number, number, number];

export function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export interface ColorStop {
  readonly at: number;
  readonly color: Rgb;
}

/** Piecewise-linear colour ramp over [0, 1]; stops must be sorted by `at`. */
export class Ramp {
  readonly stops: readonly ColorStop[];

  constructor(stops: readonly ColorStop[]) {
    if (stops.length < 2) throw new RangeError("a ramp needs at least two stops");
    for (let i = 1; i < stops.length; i++) {
      if (stops[i]!.at <= stops[i - 1]!.at) throw new RangeError("ramp stops must be strictly increasing");
    }
    this.stops = stops;
  }

  at(t: number): Rgb {
    const first = this.stops[0]!;
    const last = this.stops[this.stops.length - 1]!;
    if (!(t > first.at)) return first.color;
    if (t >= last.at) return last.color;
    let i = 1;
    while (this.stops[i]!.at < t) i++;
    const a = this.stops[i - 1]!;
    const b = this.stops[i]!;
    return lerpRgb(a.color, b.color, (t - a.at) / (b.at - a.at));
  }
}

/** Wax colour by temperature: cool crimson at the top of the lamp, white-hot at the heater. */
export const WAX_RAMP = new Ramp([
  { at: 0, color: [0.32, 0.02, 0.09] },
  { at: 0.4, color: [0.85, 0.12, 0.05] },
  { at: 0.75, color: [1.0, 0.48, 0.04] },
  { at: 1, color: [1.0, 0.86, 0.35] },
]);
