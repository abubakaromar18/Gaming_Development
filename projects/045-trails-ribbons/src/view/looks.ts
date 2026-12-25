import type { Rgb } from "./meshRenderer";

export const BACKGROUND = "#0d1020";
export const FLOOR = "#2a3050";
export const PLAYER = "#e8e4d8";
export const BLADE = "#f4f1ea";

export const PRESET_COLORS: Readonly<Record<string, Rgb>> = {
  comet: [255, 170, 70],
  laser: [90, 230, 255],
  streamer: [240, 110, 220],
};
export const FALLBACK_COLOR: Rgb = [220, 220, 220];
export const SWOOSH_COLOR: Rgb = [200, 225, 255];
export const PROJECTILE_COLOR: Rgb = [255, 220, 140];
