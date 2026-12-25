import { constant, fadeOut, holdThenFade, pointedHead, type Curve } from "./curves";
import type { RibbonStyle } from "./ribbon";

/** Everything that decides how a trail looks, separate from how it is sampled. */
export interface TrailPreset {
  readonly name: string;
  readonly style: RibbonStyle;
  /** Catmull-Rom subdivisions per sample span when smoothing is on. */
  readonly subdivisions: number;
}

export const PRESETS: readonly TrailPreset[] = [
  {
    name: "comet",
    style: { width: 18, widthCurve: fadeOut(0.7), alphaCurve: fadeOut(1.6), miterLimit: 3 },
    subdivisions: 4,
  },
  {
    name: "laser",
    style: { width: 5, widthCurve: constant(1), alphaCurve: holdThenFade(0.6), miterLimit: 2 },
    subdivisions: 2,
  },
  {
    name: "streamer",
    style: { width: 26, widthCurve: pointedHead(0.06, 1.2), alphaCurve: fadeOut(1), miterLimit: 4 },
    subdivisions: 4,
  },
];

/** Sword swooshes are brightest right behind the blade and vanish quickly. */
export const SWOOSH_ALPHA: Curve = fadeOut(2);
export const SWOOSH_SUBDIVISIONS = 5;
