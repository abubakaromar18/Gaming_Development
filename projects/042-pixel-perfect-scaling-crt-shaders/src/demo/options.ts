import { CRT_PRESET_NAMES, SCALE_MODES, type CrtPresetName, type ScaleMode } from "../core";

export interface PixelAspect {
  readonly label: string;
  readonly value: number;
}

/** Square pixels, a SNES-like 8:7, and DOS 320×200 on a 4:3 tube (6:5). */
export const PIXEL_ASPECTS: readonly PixelAspect[] = [
  { label: "1:1", value: 1 },
  { label: "8:7", value: 8 / 7 },
  { label: "6:5", value: 6 / 5 },
];

export interface LaunchOptions {
  readonly scaleMode: ScaleMode;
  readonly crtPreset: CrtPresetName;
  readonly aspect: number;
  readonly theme: number;
  readonly seed: number;
  readonly pattern: boolean;
}

export const DEFAULT_OPTIONS: LaunchOptions = {
  scaleMode: "integer",
  crtPreset: "consumer",
  aspect: 0,
  theme: 0,
  seed: 1,
  pattern: false,
};

/**
 * Reads options from a query-string lookup such as `URLSearchParams.get`.
 * A bad value keeps its default and adds a readable error, so a typo in a
 * shared link still opens the demo and says what was wrong.
 */
export function parseLaunchOptions(
  get: (key: string) => string | null,
  themeNames: readonly string[],
): { options: LaunchOptions; errors: string[] } {
  const errors: string[] = [];
  const options: { -readonly [K in keyof LaunchOptions]: LaunchOptions[K] } = { ...DEFAULT_OPTIONS };

  const choose = <T extends string>(key: string, allowed: readonly T[], apply: (v: T) => void): void => {
    const raw = get(key);
    if (raw === null) return;
    if ((allowed as readonly string[]).includes(raw)) apply(raw as T);
    else errors.push(`${key}=${raw}: expected one of ${allowed.join(", ")}`);
  };

  choose("scale", SCALE_MODES, (v) => (options.scaleMode = v));
  choose("crt", CRT_PRESET_NAMES, (v) => (options.crtPreset = v));
  choose("aspect", PIXEL_ASPECTS.map((a) => a.label), (v) => (options.aspect = PIXEL_ASPECTS.findIndex((a) => a.label === v)));
  choose("theme", themeNames, (v) => (options.theme = themeNames.indexOf(v)));
  choose("pattern", ["0", "1"], (v) => (options.pattern = v === "1"));

  const seed = get("seed");
  if (seed !== null) {
    const n = Number(seed);
    if (Number.isInteger(n) && n >= 0) options.seed = n;
    else errors.push(`seed=${seed}: expected a whole number ≥ 0`);
  }
  return { options, errors };
}
