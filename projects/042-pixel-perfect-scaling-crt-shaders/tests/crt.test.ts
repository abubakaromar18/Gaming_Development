import { describe, expect, it } from "vitest";
import {
  CRT_PRESETS,
  CRT_PRESET_NAMES,
  CrtSettingsError,
  MASK_KINDS,
  Rng,
  barrel,
  beamWeight,
  maskWeights,
  parseCrtSettings,
  shadeCrt,
  toDisplay,
  toLinear,
  vignetteFactor,
  type CrtSettings,
  type Rgb,
  type Texels,
} from "../src/core";
import { CRT_FS, NEAREST_FS, PALETTE_FS, SHARP_FS } from "../src/render/shaders";
import { CRT_UNIFORMS, PRESENT_UNIFORMS } from "../src/render/presenter";

const image = (width: number, height: number, color: (x: number, y: number) => Rgb): Texels => ({
  width,
  height,
  texel: (x, y) => color(x, y),
});

const NEUTRAL: CrtSettings = { ...CRT_PRESETS.off, enabled: true };
const brightness = (c: readonly number[]) => c.reduce((a, b) => a + b, 0);

describe("barrel distortion", () => {
  it("is the identity with no curvature", () => {
    expect(barrel(0.2, 0.7, 0)).toEqual([0.2, 0.7]);
  });

  it("keeps the centre and edge midpoints fixed and pushes corners off the picture", () => {
    const k = 0.12;
    expect(barrel(0.5, 0.5, k)).toEqual([0.5, 0.5]);
    expect(barrel(0, 0.5, k)[0]).toBeCloseTo(0, 12);
    expect(barrel(0.5, 1, k)[1]).toBeCloseTo(1, 12);
    const [cu, cv] = barrel(0, 0, k);
    expect(cu).toBeLessThan(0);
    expect(cv).toBeLessThan(0);
  });

  it("magnifies the middle: points move toward the centre of the source", () => {
    const [u] = barrel(0.75, 0.5, 0.1);
    expect(u).toBeLessThan(0.75);
    expect(u).toBeGreaterThan(0.5);
  });
});

describe("beam profile", () => {
  it("with scanlines off, the two nearest rows split the light 1:0", () => {
    for (let sy = 0.5; sy < 3.5; sy += 0.037) {
      const rowA = Math.floor(sy - 0.5);
      const total = beamWeight(sy - (rowA + 0.5), 0.5, 0) + beamWeight(sy - (rowA + 1.5), 0.5, 0);
      expect(total).toBe(1);
    }
  });

  it("is brightest at the row centre and dark in the gap", () => {
    expect(beamWeight(0, 0.5, 1)).toBe(1);
    expect(beamWeight(0.5, 0.5, 1)).toBeLessThan(0.3);
  });

  it("bright rows bloom wider than dark rows", () => {
    expect(beamWeight(0.4, 1, 1)).toBeGreaterThan(beamWeight(0.4, 0, 1) * 2);
  });
});

describe("phosphor masks", () => {
  it("are neutral at strength 0 or kind none", () => {
    expect(maskWeights("aperture", 4, 2, 0)).toEqual([1, 1, 1]);
    expect(maskWeights("none", 4, 2, 0.8)).toEqual([1, 1, 1]);
  });

  for (const kind of ["aperture", "slot"] as const) {
    it(`${kind}: every channel gets the same light over one tile, so there's no colour cast`, () => {
      const sums = [0, 0, 0];
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 6; x++) {
          const w = maskWeights(kind, x, y, 0.6);
          for (let i = 0; i < 3; i++) sums[i]! += w[i]!;
        }
      }
      expect(sums[0]).toBeCloseTo(sums[1]!, 12);
      expect(sums[1]).toBeCloseTo(sums[2]!, 12);
    });
  }

  it("slot mask gaps are staggered on alternate triads", () => {
    const dark = (x: number, y: number) => brightness(maskWeights("slot", x, y, 1)) === 0;
    expect(dark(0, 0)).toBe(true);
    expect(dark(3, 0)).toBe(false);
    expect(dark(3, 2)).toBe(true);
  });
});

describe("vignette", () => {
  it("is 1 at the centre and 1 − strength at the corners", () => {
    expect(vignetteFactor(0.5, 0.5, 0.7)).toBeCloseTo(1, 12);
    expect(vignetteFactor(0, 0, 0.7)).toBeCloseTo(0.3, 12);
    expect(vignetteFactor(0.1, 0.1, 0)).toBe(1);
  });
});

describe("shadeCrt", () => {
  it("with every effect off, reproduces the source exactly at integer scale", () => {
    const rng = new Rng(4);
    const colors = Array.from({ length: 8 * 6 }, (): Rgb => [rng.int(0, 256), rng.int(0, 256), rng.int(0, 256)]);
    const src = image(8, 6, (x, y) => colors[y * 8 + x]!);
    for (let py = 0; py < 24; py++) {
      for (let px = 0; px < 32; px++) {
        const out = shadeCrt(src, NEUTRAL, px, py, 32, 24);
        const expected = src.texel(Math.floor(px / 4), Math.floor(py / 4));
        for (let i = 0; i < 3; i++) expect(out[i]! * 255).toBeCloseTo(expected[i]!, 6);
      }
    }
  });

  it("scanlines darken the gaps between rows, not the row centres", () => {
    const grey = image(4, 4, () => [160, 160, 160]);
    const s = { ...NEUTRAL, scanlines: 1 };
    // Compare emitted light (linear), not encoded pixel values.
    const light = (py: number) => brightness(shadeCrt(grey, s, 10, py, 32, 32).map(toLinear));
    const centre = light(8 + 3); // sy ≈ row 1 centre
    const gap = light(8 * 2); // sy just past the row 1/2 boundary
    expect(gap).toBeLessThan(centre * 0.6);
  });

  it("curvature blacks out the corners", () => {
    const white = image(4, 4, () => [255, 255, 255]);
    expect(shadeCrt(white, { ...NEUTRAL, curvature: 0.1 }, 0, 0, 64, 64)).toEqual([0, 0, 0]);
    expect(brightness(shadeCrt(white, { ...NEUTRAL, curvature: 0.1 }, 32, 32, 64, 64))).toBeCloseTo(3, 9);
  });

  it("glow spills light from a bright pixel onto its dark neighbours", () => {
    const dot = image(9, 3, (x) => (x === 4 ? [255, 255, 255] : [0, 0, 0]));
    const at = (glow: number) => brightness(shadeCrt(dot, { ...NEUTRAL, glow }, 3 * 4 + 1, 5, 36, 12));
    expect(at(0)).toBe(0);
    expect(at(1)).toBeGreaterThan(0.2);
  });

  it("the mask on grey keeps the average colour neutral", () => {
    const grey = image(4, 4, () => [128, 128, 128]);
    const s = { ...NEUTRAL, mask: "aperture" as const, maskStrength: 0.5 };
    const sum = [0, 0, 0];
    for (let px = 3; px < 6; px++) {
      const c = shadeCrt(grey, s, px, 5, 32, 32).map(toLinear);
      for (let i = 0; i < 3; i++) sum[i]! += c[i]!;
    }
    expect(sum[0]).toBeCloseTo(sum[1]!, 9);
    expect(sum[1]).toBeCloseTo(sum[2]!, 9);
  });

  it("gamma helpers round-trip", () => {
    for (const c of [0, 0.2, 0.5, 1]) expect(toDisplay(toLinear(c))).toBeCloseTo(c, 12);
  });
});

describe("parseCrtSettings", () => {
  it("applies a partial override on top of a preset", () => {
    const s = parseCrtSettings({ curvature: 0.2, mask: "slot" }, CRT_PRESETS.monitor);
    expect(s).toEqual({ ...CRT_PRESETS.monitor, curvature: 0.2, mask: "slot" });
  });

  it("every preset is itself valid", () => {
    for (const name of CRT_PRESET_NAMES) expect(parseCrtSettings(CRT_PRESETS[name])).toEqual(CRT_PRESETS[name]);
  });

  it("names the field that is wrong", () => {
    expect(() => parseCrtSettings({ scanlines: 2 })).toThrow(/scanlines must be a number from 0 to 1/);
    expect(() => parseCrtSettings({ mask: "dots" })).toThrow(/mask must be one of/);
    expect(() => parseCrtSettings({ enabled: "yes" })).toThrow(/enabled/);
    expect(() => parseCrtSettings({ bloom: 1 })).toThrow(/unknown CRT setting "bloom"/);
    expect(() => parseCrtSettings([])).toThrow(CrtSettingsError);
    expect(() => parseCrtSettings({ glow: Number.NaN })).toThrow(CrtSettingsError);
  });
});

describe("shader sources", () => {
  const declares = (src: string, name: string) => new RegExp(`uniform\\s+\\w+\\s+${name};`).test(src);

  it("declare every uniform the presenter binds", () => {
    for (const name of CRT_UNIFORMS) expect(declares(CRT_FS, name), name).toBe(true);
    for (const src of [NEAREST_FS, SHARP_FS]) for (const name of PRESENT_UNIFORMS) expect(declares(src, name), name).toBe(true);
    expect(declares(PALETTE_FS, "u_indices") && declares(PALETTE_FS, "u_palette")).toBe(true);
  });

  it("take their constants from the TypeScript reference", () => {
    expect(CRT_FS).toContain("const float GAMMA = 2.2;");
    expect(CRT_FS).toContain("const float SIGMA_DARK = 0.22;");
    expect(CRT_FS).toContain("float[5](1.0, 2.0, 3.0, 2.0, 1.0)");
  });

  it("number mask kinds in the order the shader expects", () => {
    expect(MASK_KINDS).toEqual(["none", "aperture", "slot"]);
    expect(CRT_FS).toContain("u_maskKind == 2");
  });
});
