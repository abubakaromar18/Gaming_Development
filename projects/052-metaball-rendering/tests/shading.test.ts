import { describe, expect, it } from "vitest";
import {
  KERNELS,
  KERNEL_NAMES,
  HEAT_RAMP,
  SHADING,
  coverage,
  encodeGamma,
  sampleField,
  shade,
  signedDistance,
  surfaceNormal,
  type Ball,
  type Rgb,
  type ShadeParams,
} from "../src/core";

const orange: Rgb = [1, 0.5, 0];
const lone: Ball[] = [{ x: 0, y: 0, radius: 1, weight: 1, color: orange }];
const bg: Rgb = [0.02, 0.02, 0.05];
const params = (style: ShadeParams["style"], pixelSize = 0.01): ShadeParams => ({ style, threshold: 1, pixelSize, background: bg });
const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe("signed distance and coverage", () => {
  it.each(KERNEL_NAMES)("%s: estimates distance to the surface accurately near it", (name) => {
    for (const d of [0.97, 1, 1.03]) {
      const s = sampleField(lone, KERNELS[name], d, 0);
      expect(signedDistance(s.value, s.gx, s.gy, 1)).toBeCloseTo(1 - d, 2);
    }
  });

  it("covers half a pixel on the surface and fades over exactly one pixel", () => {
    expect(coverage(0, 0.1)).toBe(0.5);
    expect(coverage(-0.05, 0.1)).toBe(0);
    expect(coverage(0.05, 0.1)).toBe(1);
  });

  it.each(KERNEL_NAMES)("%s: the edge is at most two pixels wide at any zoom", (name) => {
    for (const pixelSize of [0.002, 0.02, 0.1]) {
      let partial = 0;
      for (let x = 0.5; x < 1.5; x += pixelSize) {
        const s = sampleField(lone, KERNELS[name], x, 0.0123);
        const c = coverage(signedDistance(s.value, s.gx, s.gy, 1), pixelSize);
        if (c > 0 && c < 1) partial++;
      }
      expect(partial).toBeGreaterThanOrEqual(1);
      expect(partial).toBeLessThanOrEqual(2);
    }
  });
});

describe("surfaceNormal", () => {
  it("points outward at the rim and at the viewer past the bevel", () => {
    const rim = surfaceNormal(-1, 0, 0, 1); // gradient points to −x (toward a centre on the left)
    expect(rim[0]).toBeCloseTo(1, 12);
    expect(rim[2]).toBeCloseTo(0, 12);
    const deep = surfaceNormal(-1, 0, SHADING.bevel * 2, 1);
    expect(Math.abs(deep[0]) + Math.abs(deep[1])).toBe(0);
    expect(deep[2]).toBe(1);
  });

  it("faces the viewer in a flat saddle instead of pointing at random", () => {
    const n = surfaceNormal(1e-9, -1e-9, 0, 1);
    expect(n[2]).toBeCloseTo(1, 6);
  });

  it("is always unit length", () => {
    for (const sd of [0, 0.1, 0.3, 1]) {
      const n = surfaceNormal(0.3, -0.7, sd, 1);
      expect(Math.hypot(...n)).toBeCloseTo(1, 12);
    }
  });
});

describe("saddles", () => {
  it("keeps the distance estimate finite and small in the neck between two blobs", () => {
    // Two balls placed so the saddle point sits almost exactly on the threshold.
    const pair: Ball[] = [
      { x: -1.3, y: 0, radius: 1, weight: 1, color: orange },
      { x: 1.3, y: 0, radius: 1, weight: 1, color: orange },
    ];
    const s = sampleField(pair, KERNELS.wyvill, 0, 0);
    expect(Math.hypot(s.gx, s.gy)).toBeLessThan(1e-9);
    const sd = signedDistance(s.value, s.gx, s.gy, 1);
    expect(Math.abs(sd)).toBeLessThan(Math.abs(s.value - 1) / SHADING.gradientFloor + 1e-12);
  });
});

describe("shade", () => {
  const at = (style: ShadeParams["style"], x: number, y: number) => shade(sampleField(lone, KERNELS.wyvill, x, y), params(style));

  it("lava: leaves the background untouched far away and glows just outside", () => {
    expect(at("lava", 3, 0)).toEqual(bg);
    const halo = at("lava", 1.05, 0);
    expect(luma(halo)).toBeGreaterThan(luma(bg));
  });

  it("lava: lights the side facing the light (top-left, y down)", () => {
    const lit = at("lava", -0.6, -0.6);
    const shadowed = at("lava", 0.6, 0.6);
    expect(luma(lit)).toBeGreaterThan(luma(shadowed) * 1.5);
  });

  it("lava: keeps the ball's hue at the centre", () => {
    const c = at("lava", 0, 0);
    expect(c[0]).toBeGreaterThan(c[1]);
    expect(c[1]).toBeGreaterThan(c[2]);
  });

  it("toon: inks a rim a few pixels wide and fills the inside", () => {
    const pixel = 0.01;
    const ink = at("toon", 1 - pixel, 0);
    const fill = at("toon", 1 - 10 * pixel, 0);
    expect(luma(ink)).toBeLessThan(0.25 * luma(fill));
    expect(at("toon", 2, 0)).toEqual(bg);
  });

  it("field: draws a white line on the surface", () => {
    const line = at("field", 1, 0);
    expect(line[0]).toBeCloseTo(1, 1);
    expect(line[1]).toBeCloseTo(1, 1);
    expect(line[2]).toBeCloseTo(1, 1);
    expect(luma(at("field", 0.5, 0))).toBeLessThan(0.99);
  });

  it("field: shows empty space as the bottom of the heat ramp, with no iso line at zero", () => {
    const empty = at("field", 5, 5);
    expect(empty).toEqual(HEAT_RAMP.at(0));
  });

  it("field: draws iso lines between the bands, not inside them", () => {
    // Along +x the Wyvill value passes 0.75 (a band) at some distance; find a
    // pixel on it and one halfway between bands.
    const k = KERNELS.wyvill;
    let onBand = 0;
    for (let x = 1; x < 2; x += 0.0005) {
      if (Math.abs(sampleField(lone, k, x, 0).value - 0.75) < 0.002) onBand = x;
    }
    const off = sampleField(lone, k, onBand, 0).value > 0.625 ? onBand + 0.05 : onBand - 0.05;
    expect(luma(at("field", onBand, 0))).toBeGreaterThan(luma(at("field", off, 0)));
  });
});

describe("encodeGamma", () => {
  it("maps linear light to display values and clamps", () => {
    expect(encodeGamma([0, 1, 2])).toEqual([0, 1, 1]);
    expect(encodeGamma([0.5, 0.5, 0.5])[0]).toBeCloseTo(Math.pow(0.5, 1 / 2.2), 12);
  });
});
