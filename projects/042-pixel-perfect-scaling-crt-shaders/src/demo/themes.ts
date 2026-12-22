import { definePalette, parseHex, type Rgb } from "../core";

/**
 * Logical colour slots for the harbour scene. The art only ever writes these
 * indices; a theme decides what colour each one is.
 */
export const C = {
  VOID: 0,
  SKY: 1,
  STAR: 2,
  STAR_DIM: 3,
  MOON: 4,
  MOON_HALO: 5,
  FAR_HILLS: 6,
  NEAR_HILLS: 7,
  WATER0: 8,
  WATER1: 9,
  WATER2: 10,
  WATER3: 11,
  WOOD: 12,
  STONE: 13,
  TOWER_WHITE: 14,
  TOWER_RED: 15,
  LAMP_ON: 16,
  LAMP_OFF: 17,
  HULL: 18,
  SAIL: 19,
  HULL_RED: 20,
  HULL_BLUE: 21,
  HULL_GREEN: 22,
  REFLECTION: 23,
  WINDOW: 24,
} as const;

export const COLOR_COUNT = 25;

export interface Theme {
  readonly name: string;
  /** One colour per slot in `C`. SKY is replaced per scanline by the gradient. */
  readonly colors: readonly Rgb[];
  readonly skyTop: Rgb;
  readonly skyHorizon: Rgb;
  /** If set, every resolved colour is snapped to this brightness ramp (a limited-palette look). */
  readonly ramp?: readonly Rgb[];
}

function theme(name: string, hexes: readonly string[], skyTop: string, skyHorizon: string, ramp?: readonly string[]): Theme {
  const palette = definePalette(name, hexes);
  if (palette.colors.length !== COLOR_COUNT) {
    throw new Error(`theme ${name} has ${palette.colors.length} colours, expected ${COLOR_COUNT}`);
  }
  return {
    name,
    colors: palette.colors,
    skyTop: parseHex(skyTop),
    skyHorizon: parseHex(skyHorizon),
    ...(ramp ? { ramp: definePalette(`${name} ramp`, ramp).colors } : {}),
  };
}

// Order follows C: void, sky, star, dim star, moon, halo, far hills, near hills,
// water ×4, wood, stone, tower white, tower red, lamp on, lamp off,
// hull, sail, red/blue/green hulls, reflection, window.
const DUSK = [
  "#0b0a14", "#ff8855", "#fff4d6", "#8a7fa8", "#fff1c9", "#e8a07a", "#6b4a7a", "#3b2b52",
  "#2a3a6e", "#3b5a94", "#5a7fb8", "#8fb0d8", "#6b4430", "#4a4458", "#e8e0d0", "#b8403a",
  "#ffe27a", "#6a5a3a", "#8a5a3a", "#f0e6d2", "#c0443c", "#3c6cc0", "#3c9a5a", "#1f2a52", "#ffcc66",
];

const NIGHT = [
  "#05060c", "#1c2a5a", "#ffffff", "#6a7090", "#f4f4e8", "#4a5a8a", "#1f2a4a", "#121a33",
  "#0c1630", "#16284a", "#22406a", "#3a6090", "#3a2a22", "#262838", "#a8aec0", "#6a2a30",
  "#fff0a0", "#3a3428", "#4a3428", "#9aa0b0", "#7a2a2a", "#2a3a7a", "#2a5a3a", "#0a1226", "#ffd27a",
];

export const THEMES: readonly Theme[] = [
  theme("dusk", DUSK, "#2a1f4f", "#ff9a5a"),
  theme("night", NIGHT, "#03040c", "#1c2a5a"),
  theme("handheld", DUSK, "#2a1f4f", "#ff9a5a", ["#1b2a1a", "#3f5a2c", "#8aa04a", "#d0dc90"]),
  theme("amber", NIGHT, "#03040c", "#2a3a6a", ["#140a00", "#4a2800", "#a86410", "#ffc860"]),
];
