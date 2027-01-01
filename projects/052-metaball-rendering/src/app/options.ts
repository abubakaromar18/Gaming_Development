import { isFieldMode, isKernelName, isStyleName, MAX_SPLAT_BALLS, type FieldMode, type KernelName, type StyleName } from "../core";

export interface LaunchOptions {
  readonly kernel: KernelName;
  readonly mode: FieldMode;
  readonly style: StyleName;
  readonly count: number;
  readonly seed: number;
  readonly threshold: number;
}

export const DEFAULT_OPTIONS: LaunchOptions = {
  kernel: "wyvill",
  mode: "per-pixel",
  style: "lava",
  count: 18,
  seed: 1,
  threshold: 1,
};

export const THRESHOLD_RANGE = { min: 0.3, max: 3 } as const;

/**
 * Reads launch options from a key → value lookup (the URL query in the app).
 * A bad value keeps its default and produces one readable message, so a typo
 * in a shared link degrades gracefully instead of breaking the page.
 */
export function parseLaunchOptions(get: (key: string) => string | null): { options: LaunchOptions; errors: string[] } {
  const errors: string[] = [];
  const options: { -readonly [K in keyof LaunchOptions]: LaunchOptions[K] } = { ...DEFAULT_OPTIONS };

  const kernel = get("kernel");
  if (kernel !== null) {
    if (isKernelName(kernel)) options.kernel = kernel;
    else errors.push(`kernel: "${kernel}" is not one of wyvill, inverse-square, gaussian`);
  }
  const mode = get("mode");
  if (mode !== null) {
    if (isFieldMode(mode)) options.mode = mode;
    else errors.push(`mode: "${mode}" is not one of per-pixel, splat`);
  }
  const style = get("style");
  if (style !== null) {
    if (isStyleName(style)) options.style = style;
    else errors.push(`style: "${style}" is not one of lava, toon, field`);
  }
  const count = readNumber(get, "count", errors);
  if (count !== undefined) {
    if (Number.isInteger(count) && count >= 1 && count <= MAX_SPLAT_BALLS) options.count = count;
    else errors.push(`count: must be a whole number from 1 to ${MAX_SPLAT_BALLS}`);
  }
  const seed = readNumber(get, "seed", errors);
  if (seed !== undefined) {
    if (Number.isInteger(seed) && seed >= 0) options.seed = seed;
    else errors.push("seed: must be a non-negative whole number");
  }
  const threshold = readNumber(get, "threshold", errors);
  if (threshold !== undefined) {
    if (threshold >= THRESHOLD_RANGE.min && threshold <= THRESHOLD_RANGE.max) options.threshold = threshold;
    else errors.push(`threshold: must be between ${THRESHOLD_RANGE.min} and ${THRESHOLD_RANGE.max}`);
  }
  return { options, errors };
}

function readNumber(get: (key: string) => string | null, key: string, errors: string[]): number | undefined {
  const raw = get(key);
  if (raw === null) return undefined;
  const n = raw.trim() === "" ? NaN : Number(raw);
  if (!Number.isFinite(n)) {
    errors.push(`${key}: "${raw}" is not a number`);
    return undefined;
  }
  return n;
}
