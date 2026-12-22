import { describe, expect, it } from "vitest";
import {
  Rng,
  ScalingError,
  chooseIntegerScale,
  computeViewport,
  deviceSize,
  linearBlendWeight,
  nearestSpanWidths,
  screenToVirtual,
  sharpBilinearCoord,
} from "../src/core";

const SRC = { width: 320, height: 180 };

describe("computeViewport", () => {
  it("fills a 1080p window exactly at 6× integer scale", () => {
    const vp = computeViewport("integer", SRC, { width: 1920, height: 1080 });
    expect(vp).toEqual({ x: 0, y: 0, width: 1920, height: 1080, scaleX: 6, scaleY: 6, integer: true });
  });

  it("letterboxes a 1366×768 laptop screen to 4× and centres it", () => {
    const vp = computeViewport("integer", SRC, { width: 1366, height: 768 });
    expect(vp).toMatchObject({ x: 43, y: 24, width: 1280, height: 720, integer: true });
  });

  it("fit mode uses the whole height at a fractional scale", () => {
    const vp = computeViewport("fit", SRC, { width: 1366, height: 768 });
    expect(vp.height).toBe(768);
    expect(vp.width).toBe(1365);
    expect(vp.integer).toBe(false);
  });

  it("sharp mode covers the same rectangle as fit", () => {
    const out = { width: 1000, height: 700 };
    expect(computeViewport("sharp", SRC, out)).toEqual(computeViewport("fit", SRC, out));
  });

  it("stretch mode fills the window and ignores aspect", () => {
    expect(computeViewport("stretch", SRC, { width: 800, height: 800 })).toMatchObject({ x: 0, y: 0, width: 800, height: 800 });
  });

  it("integer mode falls back to fit when the window is smaller than 1×", () => {
    const vp = computeViewport("integer", SRC, { width: 200, height: 150 });
    expect(vp.integer).toBe(false);
    expect(vp.width).toBe(200);
    expect(vp.scaleX).toBeLessThan(1);
  });

  it("the picture never leaves the window, whatever the mode", () => {
    const rng = new Rng(7);
    for (let i = 0; i < 300; i++) {
      const out = { width: rng.int(1, 4000), height: rng.int(1, 3000) };
      for (const mode of ["integer", "sharp", "fit", "stretch"] as const) {
        const vp = computeViewport(mode, SRC, out, { pixelAspect: rng.range(0.5, 2) });
        expect(vp.x).toBeGreaterThanOrEqual(0);
        expect(vp.y).toBeGreaterThanOrEqual(0);
        expect(vp.x + vp.width).toBeLessThanOrEqual(out.width);
        expect(vp.y + vp.height).toBeLessThanOrEqual(out.height);
      }
    }
  });

  it("rejects fractional or empty sizes and bad aspects", () => {
    expect(() => computeViewport("fit", SRC, { width: 0, height: 10 })).toThrow(ScalingError);
    expect(() => computeViewport("fit", { width: 1.5, height: 2 }, { width: 10, height: 10 })).toThrow(ScalingError);
    expect(() => computeViewport("fit", SRC, { width: 10, height: 10 }, { pixelAspect: 0 })).toThrow(ScalingError);
  });
});

describe("chooseIntegerScale with non-square pixels", () => {
  it("draws DOS 320×200 at 6:5 pixels as exactly 6×5 on a 1080p screen", () => {
    expect(chooseIntegerScale({ width: 320, height: 200 }, { width: 1920, height: 1080 }, 1.2)).toEqual({ kx: 6, ky: 5, aspectError: 0 });
  });

  it("finds the exact 8:7 pair when there is room", () => {
    const k = chooseIntegerScale(SRC, { width: 2560, height: 1440 }, 8 / 7);
    expect(k).toMatchObject({ kx: 8, ky: 7 });
    expect(k!.aspectError).toBeCloseTo(0, 12);
  });

  it("prefers the closest shape when nothing is within tolerance", () => {
    // 1080p allows at most 6×6; 6:5 is the closest pair to 8:7 (0.05 off).
    const k = chooseIntegerScale(SRC, { width: 1920, height: 1080 }, 8 / 7)!;
    expect([k.kx, k.ky]).toEqual([6, 5]);
    expect(k.aspectError).toBeCloseTo(0.05, 6);
  });

  it("returns null when not even 1× fits", () => {
    expect(chooseIntegerScale(SRC, { width: 319, height: 1000 })).toBeNull();
  });
});

describe("nearestSpanWidths", () => {
  it("is a single width at integer scales", () => {
    expect(nearestSpanWidths(1280, 320)).toEqual([4]);
  });

  it("mixes two widths at fractional scales", () => {
    expect(nearestSpanWidths(1365, 320)).toEqual([4, 5]);
  });

  it("never differs by more than one pixel, for any scale up", () => {
    const rng = new Rng(3);
    for (let i = 0; i < 200; i++) {
      const src = rng.int(1, 400);
      const widths = nearestSpanWidths(src + rng.int(0, 3000), src);
      expect(widths.length).toBeLessThanOrEqual(2);
      expect(widths.at(-1)! - widths[0]!).toBeLessThanOrEqual(1);
    }
  });
});

describe("screenToVirtual", () => {
  const vp = computeViewport("integer", SRC, { width: 1366, height: 768 });

  it("maps the centre of every source pixel back to that pixel", () => {
    for (let y = 0; y < SRC.height; y += 7) {
      for (let x = 0; x < SRC.width; x += 11) {
        const px = vp.x + (x + 0.5) * vp.scaleX;
        const py = vp.y + (y + 0.5) * vp.scaleY;
        expect(screenToVirtual(vp, SRC, px, py)).toEqual({ x, y });
      }
    }
  });

  it("returns null in the letterbox", () => {
    expect(screenToVirtual(vp, SRC, 10, 300)).toBeNull();
    expect(screenToVirtual(vp, SRC, vp.x + vp.width, 300)).toBeNull();
    expect(screenToVirtual(vp, SRC, 500, vp.y - 1)).toBeNull();
  });
});

describe("deviceSize", () => {
  it("multiplies by the device pixel ratio and rounds", () => {
    expect(deviceSize(683, 384, 2)).toEqual({ width: 1366, height: 768 });
    expect(deviceSize(100.4, 50, 1.25)).toEqual({ width: 126, height: 63 });
  });

  it("treats a missing ratio as 1 and never returns zero", () => {
    expect(deviceSize(0, 10, Number.NaN)).toEqual({ width: 1, height: 10 });
  });
});

describe("sharpBilinearCoord", () => {
  it("keeps texel centres fixed at any scale", () => {
    for (const s of [1, 2.5, 4.27, 9]) {
      for (const n of [0, 3, 17]) expect(sharpBilinearCoord(n + 0.5, s)).toBeCloseTo(n + 0.5, 12);
    }
  });

  it("is plain bilinear at scale 1 and below", () => {
    for (const t of [0.1, 3.7, 9.99]) {
      expect(sharpBilinearCoord(t, 1)).toBeCloseTo(t, 12);
      expect(sharpBilinearCoord(t, 0.5)).toBeCloseTo(t, 12);
    }
  });

  it("returns the pure colour inside a texel and a 50/50 blend exactly on its edge", () => {
    const s = 4.27;
    expect(linearBlendWeight(sharpBilinearCoord(5.2, s))).toBe(0);
    expect(linearBlendWeight(sharpBilinearCoord(5.8, s))).toBe(0);
    expect(linearBlendWeight(sharpBilinearCoord(6, s))).toBeCloseTo(0.5, 12);
  });

  it("is continuous and never runs backwards", () => {
    let prev = -Infinity;
    for (let t = 0; t < 8; t += 0.001) {
      const c = sharpBilinearCoord(t, 3.3);
      expect(c).toBeGreaterThanOrEqual(prev - 1e-9);
      if (prev !== -Infinity) expect(c - prev).toBeLessThan(0.01);
      prev = c;
    }
  });

  it("blends at most one output pixel across each texel edge", () => {
    for (const s of [1.5, 2.25, 4.27, 6.6]) {
      const outputPixels = Math.floor(100 * s);
      const blendedPerEdge = new Map<number, number>();
      for (let i = 0; i < outputPixels; i++) {
        const t = (i + 0.5) / s;
        const w = linearBlendWeight(sharpBilinearCoord(t, s));
        if (w > 1e-9 && w < 1 - 1e-9) {
          const edge = Math.round(t);
          blendedPerEdge.set(edge, (blendedPerEdge.get(edge) ?? 0) + 1);
        }
      }
      for (const count of blendedPerEdge.values()) expect(count).toBe(1);
    }
  });
});
