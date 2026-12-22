import { describe, expect, it } from "vitest";
import { Crossfade, IndexedSurface, PaletteImage, Rng, type Rgb } from "../src/core";
import { HORIZON, HarborScene, VIRTUAL } from "../src/demo/harbor";
import { DEFAULT_OPTIONS, parseLaunchOptions } from "../src/demo/options";
import { ridgeline } from "../src/demo/terrain";
import { renderTestPattern } from "../src/demo/testPattern";
import { C, COLOR_COUNT, THEMES, type Theme } from "../src/demo/themes";

const frame = (scene: HarborScene) => {
  const s = new IndexedSurface(VIRTUAL.width, VIRTUAL.height);
  scene.render(s);
  return s;
};
const theme = (name: string) => THEMES.find((t) => t.name === name)!;
const key = (c: Rgb) => c.join(",");

describe("HarborScene", () => {
  it("is deterministic: same seed and steps, same frame", () => {
    const a = new HarborScene(5);
    const b = new HarborScene(5);
    for (let i = 0; i < 300; i++) {
      a.step(1 / 60);
      b.step(1 / 60);
    }
    expect(frame(a).pixels).toEqual(frame(b).pixels);
  });

  it("different seeds give different hills and stars", () => {
    expect(frame(new HarborScene(1)).pixels).not.toEqual(frame(new HarborScene(2)).pixels);
  });

  it("only draws indices the themes define", () => {
    const scene = new HarborScene(3);
    for (let i = 0; i < 20; i++) {
      scene.step(0.7);
      expect(Math.max(...frame(scene).pixels)).toBeLessThan(COLOR_COUNT);
    }
  });

  it("boats move and wrap but stay on the picture", () => {
    const scene = new HarborScene(9);
    const before = frame(scene).pixels;
    scene.step(2);
    expect(frame(scene).pixels).not.toEqual(before);
    for (let i = 0; i < 200; i++) scene.step(1);
    const s = frame(scene);
    let hulls = 0;
    for (const p of s.pixels) if (p === C.HULL_RED || p === C.HULL_BLUE || p === C.HULL_GREEN) hulls++;
    expect(hulls).toBeGreaterThan(0);
  });

  it("rejects negative or infinite dt", () => {
    expect(() => new HarborScene(1).step(-0.1)).toThrow(RangeError);
    expect(() => new HarborScene(1).step(Infinity)).toThrow(RangeError);
  });
});

describe("scanline palettes", () => {
  const paletteAt = (scene: HarborScene, t: Theme) => {
    const img = new PaletteImage(VIRTUAL.height);
    scene.writePalette(img, new Crossfade(t));
    return img;
  };

  it("one SKY index becomes a gradient of many colours", () => {
    const img = paletteAt(new HarborScene(1), theme("dusk"));
    const sky = new Set(Array.from({ length: HORIZON }, (_, y) => key(img.colorAt(C.SKY, y))));
    expect(sky.size).toBeGreaterThan(50);
    expect(img.colorAt(C.SKY, 0)).toEqual(theme("dusk").skyTop);
    expect(img.colorAt(C.SKY, HORIZON - 1)).toEqual(theme("dusk").skyHorizon);
  });

  it("water animates by colour cycling, without redrawing its pixels", () => {
    const scene = new HarborScene(2);
    const band = (s: IndexedSurface) => s.pixels.slice(HORIZON * s.width, (HORIZON + 10) * s.width);
    const pixels = band(frame(scene));
    const colours = paletteAt(scene, theme("dusk")).colorAt(C.WATER1, HORIZON + 5);
    scene.step(0.2);
    expect(band(frame(scene))).toEqual(pixels);
    expect(paletteAt(scene, theme("dusk")).colorAt(C.WATER1, HORIZON + 5)).not.toEqual(colours);
  });

  it("limited themes only ever show their ramp colours", () => {
    const t = theme("handheld");
    const allowed = new Set(t.ramp!.map(key));
    const img = paletteAt(new HarborScene(4), t);
    for (let y = 0; y < VIRTUAL.height; y++) {
      for (let i = 0; i < COLOR_COUNT; i++) expect(allowed.has(key(img.colorAt(i, y)))).toBe(true);
    }
  });

  it("a crossfade blends the two themes row by row", () => {
    const scene = new HarborScene(1);
    const fade = new Crossfade(theme("dusk"));
    fade.start(theme("night"), 1);
    fade.step(0.5);
    const img = new PaletteImage(VIRTUAL.height);
    scene.writePalette(img, fade);
    const dusk = paletteAt(scene, theme("dusk")).colorAt(C.MOON, 10);
    const night = paletteAt(scene, theme("night")).colorAt(C.MOON, 10);
    const mid = img.colorAt(C.MOON, 10);
    for (let i = 0; i < 3; i++) expect(mid[i]).toBe(Math.round((dusk[i]! + night[i]!) / 2));
  });
});

describe("test pattern", () => {
  it("has a one-pixel border and a one-pixel checkerboard", () => {
    const s = new IndexedSurface(VIRTUAL.width, VIRTUAL.height);
    renderTestPattern(s);
    for (const [x, y] of [[0, 0], [319, 0], [0, 179], [319, 179], [160, 0]]) expect(s.get(x!, y!)).toBe(C.TOWER_WHITE);
    expect(s.get(12, 12)).not.toBe(s.get(13, 12));
    expect(s.get(12, 12)).toBe(s.get(13, 13));
  });
});

describe("ridgeline", () => {
  it("is normalised to 0–1 and deterministic per seed", () => {
    const a = ridgeline(320, new Rng(1), 0.5);
    expect(a.length).toBe(320);
    expect(Math.min(...a)).toBe(0);
    expect(Math.max(...a)).toBe(1);
    expect(ridgeline(320, new Rng(1), 0.5)).toEqual(a);
  });

  it("rejects bad parameters", () => {
    expect(() => ridgeline(1, new Rng(1), 0.5)).toThrow(RangeError);
    expect(() => ridgeline(10, new Rng(1), 1)).toThrow(RangeError);
  });
});

describe("parseLaunchOptions", () => {
  const parse = (query: string) => {
    const p = new URLSearchParams(query);
    return parseLaunchOptions((k) => p.get(k), THEMES.map((t) => t.name));
  };

  it("uses defaults for an empty query", () => {
    expect(parse("")).toEqual({ options: DEFAULT_OPTIONS, errors: [] });
  });

  it("reads every option", () => {
    expect(parse("scale=sharp&crt=arcade&aspect=8:7&theme=amber&seed=42&pattern=1").options).toEqual({
      scaleMode: "sharp",
      crtPreset: "arcade",
      aspect: 1,
      theme: 3,
      seed: 42,
      pattern: true,
    });
  });

  it("keeps defaults for bad values and explains each one", () => {
    const { options, errors } = parse("scale=huge&seed=-3&theme=noir");
    expect(options).toEqual(DEFAULT_OPTIONS);
    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatch(/^scale=huge: expected one of integer, sharp, fit, stretch/);
  });
});
