import { describe, expect, it } from "vitest";
import {
  Crossfade,
  MISSING_COLOR,
  PaletteError,
  PaletteImage,
  cycleColors,
  definePalette,
  lerpColors,
  luma,
  parseHex,
  quantizeToRamp,
  silhouetteSwap,
  swapTable,
  validateCycles,
  type Rgb,
} from "../src/core";

describe("palettes", () => {
  it("parses #rrggbb with or without the hash", () => {
    expect(parseHex("#ff8000")).toEqual([255, 128, 0]);
    expect(parseHex("0A0b0C")).toEqual([10, 11, 12]);
  });

  it("rejects malformed colours and oversize palettes", () => {
    expect(() => parseHex("#fff")).toThrow(PaletteError);
    expect(() => definePalette("big", Array.from({ length: 257 }, () => "#000000"))).toThrow(/1–256/);
    expect(() => definePalette("empty", [])).toThrow(PaletteError);
  });

  it("quantizing to a ramp keeps light and dark order", () => {
    const ramp: Rgb[] = [[10, 20, 10], [60, 90, 40], [140, 160, 70], [210, 220, 140]];
    const source: Rgb[] = [[0, 0, 0], [80, 20, 120], [200, 100, 50], [255, 255, 255], [120, 120, 120]];
    const out = quantizeToRamp(source, ramp);
    for (const c of out) expect(ramp).toContainEqual(c);
    expect(out[0]).toEqual(ramp[0]);
    expect(out[3]).toEqual(ramp[3]);
    const order = (cs: readonly Rgb[]) => cs.map((c, i) => [luma(c), i] as const).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    const sourceOrder = order(source);
    for (let i = 1; i < sourceOrder.length; i++) {
      expect(luma(out[sourceOrder[i]!]!)).toBeGreaterThanOrEqual(luma(out[sourceOrder[i - 1]!]!));
    }
  });

  it("blends palettes of equal length only", () => {
    expect(lerpColors([[0, 0, 0]], [[255, 100, 50]], 0.5)).toEqual([[128, 50, 25]]);
    expect(() => lerpColors([[0, 0, 0]], [], 0.5)).toThrow(PaletteError);
  });
});

describe("swap tables", () => {
  it("is the identity except for the listed pairs", () => {
    const t = swapTable([[18, 20]]);
    expect(t[18]).toBe(20);
    expect(t[17]).toBe(17);
    expect(t[255]).toBe(255);
  });

  it("silhouettes map everything but transparency to one index", () => {
    const t = silhouetteSwap(23);
    expect(t[0]).toBe(0);
    expect(new Set(t.subarray(1))).toEqual(new Set([23]));
  });

  it("rejects indices outside 0–255", () => {
    expect(() => swapTable([[3, 256]])).toThrow(PaletteError);
    expect(() => silhouetteSwap(-1)).toThrow(PaletteError);
  });
});

describe("colour cycling", () => {
  const base: Rgb[] = [[0, 0, 0], [10, 0, 0], [20, 0, 0], [30, 0, 0], [99, 99, 99]];
  const range = { start: 1, end: 3, rate: 2 };

  it("is the base palette at time 0", () => {
    expect(cycleColors(base, [range], 0)).toEqual(base);
  });

  it("shifts one slot every 1/rate seconds and wraps after a full cycle", () => {
    expect(cycleColors(base, [range], 0.5).slice(1, 4)).toEqual([[30, 0, 0], [10, 0, 0], [20, 0, 0]]);
    expect(cycleColors(base, [range], 1.5)).toEqual(base);
  });

  it("runs backwards with a negative rate", () => {
    expect(cycleColors(base, [{ ...range, rate: -2 }], 0.5).slice(1, 4)).toEqual([[20, 0, 0], [30, 0, 0], [10, 0, 0]]);
  });

  it("blended cycles are halfway between steps at half a step", () => {
    const half = cycleColors(base, [{ ...range, blend: true }], 0.25);
    expect(half[2]).toEqual([15, 0, 0]);
    expect(cycleColors(base, [{ ...range, blend: true }], 0.5)).toEqual(cycleColors(base, [range], 0.5));
  });

  it("never touches colours outside the range", () => {
    for (const t of [0.3, 7.1, 100]) {
      const out = cycleColors(base, [range], t);
      expect(out[0]).toEqual(base[0]);
      expect(out[4]).toEqual(base[4]);
    }
  });

  it("rejects overlapping or out-of-palette ranges", () => {
    expect(() => validateCycles([{ start: 1, end: 3, rate: 1 }, { start: 3, end: 4, rate: 1 }], 5)).toThrow(/overlap/);
    expect(() => validateCycles([{ start: 3, end: 5, rate: 1 }], 5)).toThrow(PaletteError);
    expect(() => validateCycles([{ start: 2, end: 2, rate: 1 }], 5)).toThrow(PaletteError);
    expect(() => validateCycles([{ start: 1, end: 2, rate: Number.NaN }], 5)).toThrow(PaletteError);
  });
});

describe("PaletteImage", () => {
  it("starts with every slot showing the missing colour", () => {
    const img = new PaletteImage(2);
    expect(img.colorAt(0, 0)).toEqual(MISSING_COLOR);
    expect(img.colorAt(255, 1)).toEqual(MISSING_COLOR);
  });

  it("gives each row its own colours and pads the rest", () => {
    const img = new PaletteImage(3);
    img.setRow(1, [[1, 2, 3], [4, 5, 6]]);
    expect(img.colorAt(1, 1)).toEqual([4, 5, 6]);
    expect(img.colorAt(2, 1)).toEqual(MISSING_COLOR);
    expect(img.colorAt(0, 0)).toEqual(MISSING_COLOR);
    expect(img.data[(1 * 256 + 0) * 4 + 3]).toBe(255);
  });

  it("rejects rows outside the image", () => {
    expect(() => new PaletteImage(3).setRow(3, [])).toThrow(PaletteError);
    expect(() => new PaletteImage(0)).toThrow(PaletteError);
  });
});

describe("Crossfade", () => {
  it("eases from 0 to 1 over the duration, then settles on the target", () => {
    const f = new Crossfade("dusk");
    expect(f.start("night", 1)).toBe(true);
    expect(f.mix).toBe(0);
    f.step(0.5);
    expect(f.mix).toBeCloseTo(0.5, 12);
    f.step(0.25);
    expect(f.mix).toBeCloseTo(0.84375, 12);
    f.step(1);
    expect(f.active).toBe(false);
    expect([f.from, f.to, f.mix]).toEqual(["night", "night", 1]);
  });

  it("refuses a new fade while one is running", () => {
    const f = new Crossfade(0);
    f.start(1, 1);
    f.step(0.1);
    expect(f.start(2, 1)).toBe(false);
    expect(f.to).toBe(1);
  });

  it("a zero-length fade switches at once", () => {
    const f = new Crossfade("a");
    f.start("b", 0);
    expect([f.active, f.from, f.to]).toEqual([false, "b", "b"]);
    expect(f.mix).toBe(1);
  });
});
