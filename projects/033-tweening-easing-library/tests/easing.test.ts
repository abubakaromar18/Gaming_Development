import { describe, expect, it } from "vitest";
import {
  back,
  cubicBezier,
  easeInOut,
  easeOut,
  easingByName,
  easings,
  elastic,
  isEasingName,
  linear,
  power,
  reverse,
  steps,
} from "../src/core/easing";

const samples = Array.from({ length: 101 }, (_, i) => i / 100);
const named = Object.entries(easings);

describe("named easings", () => {
  it.each(named)("%s starts at 0 and ends at exactly 1", (_, ease) => {
    expect(ease(0)).toBeCloseTo(0, 12);
    expect(ease(1)).toBe(1);
  });

  it.each(named)("%s is finite everywhere in [0, 1]", (_, ease) => {
    for (const t of samples) expect(Number.isFinite(ease(t))).toBe(true);
  });

  it("monotonic families never go backwards", () => {
    const monotonic = named.filter(([name]) => !/back|elastic|bounce/.test(name));
    for (const [name, ease] of monotonic) {
      for (let i = 1; i < samples.length; i++) {
        expect(ease(samples[i]!), name).toBeGreaterThanOrEqual(ease(samples[i - 1]!) - 1e-12);
      }
    }
  });

  it("out is the point reflection of in, for every family", () => {
    const families = ["quad", "cubic", "quart", "quint", "sine", "expo", "circ", "back", "elastic", "bounce"] as const;
    for (const f of families) {
      const ein = easingByName(`${f}In`);
      const eout = easingByName(`${f}Out`);
      for (const t of samples) expect(eout(t), f).toBeCloseTo(1 - ein(1 - t), 10);
    }
  });

  it("inOut curves pass through the midpoint and are symmetric", () => {
    for (const [name, ease] of named.filter(([n]) => n.endsWith("InOut"))) {
      expect(ease(0.5), name).toBeCloseTo(0.5, 10);
      for (const t of samples) expect(ease(t), name).toBeCloseTo(1 - ease(1 - t), 10);
    }
  });

  it("back overshoots below 0 on the way in and above 1 on the way out", () => {
    expect(Math.min(...samples.map(easings.backIn))).toBeLessThan(-0.09);
    expect(Math.max(...samples.map(easings.backOut))).toBeGreaterThan(1.09);
  });

  it("bounceOut touches 1 at each bounce", () => {
    expect(easings.bounceOut(1 / 2.75)).toBeCloseTo(1, 10);
    expect(easings.bounceOut(2 / 2.75)).toBeCloseTo(1, 10);
  });

  it("elasticOut oscillates around 1 before settling", () => {
    const values = samples.map(easings.elasticOut);
    expect(Math.max(...values)).toBeGreaterThan(1.2);
    expect(values.slice(60).every((v) => Math.abs(v - 1) < 0.05)).toBe(true);
  });

  it("matches known reference values", () => {
    expect(easings.quadIn(0.5)).toBe(0.25);
    expect(easings.cubicOut(0.5)).toBe(0.875);
    expect(easings.sineInOut(0.25)).toBeCloseTo((1 - Math.cos(Math.PI / 4)) / 2, 12);
  });
});

describe("lookup by name", () => {
  it("resolves known names and rejects unknown ones", () => {
    expect(easingByName("linear")).toBe(linear);
    expect(isEasingName("cubicInOut")).toBe(true);
    expect(isEasingName("toString")).toBe(false);
    expect(() => easingByName("wobbly")).toThrow(/unknown easing "wobbly"/);
  });
});

describe("combinators and factories", () => {
  it("easeOut and easeInOut derive curves from any ease-in", () => {
    const quad = power(2);
    expect(easeOut(quad)(0.5)).toBe(0.75);
    expect(easeInOut(quad)(0.25)).toBe(0.125);
  });

  it("reverse plays a curve from 1 to 0", () => {
    const r = reverse(easings.quadIn);
    expect(r(0)).toBe(1);
    expect(r(1)).toBe(0);
  });

  it("steps holds values in discrete jumps", () => {
    const s = steps(4);
    expect([0, 0.24, 0.25, 0.6, 0.99, 1].map(s)).toEqual([0, 0, 0.25, 0.5, 0.75, 1]);
  });

  it("factories reject bad parameters", () => {
    expect(() => power(0)).toThrow(RangeError);
    expect(() => steps(0)).toThrow(RangeError);
    expect(() => steps(1.5)).toThrow(RangeError);
    expect(() => elastic(0.5)).toThrow(RangeError);
    expect(() => elastic(1, 0)).toThrow(RangeError);
    expect(() => back(Number.NaN)).toThrow(RangeError);
  });
});

describe("cubicBezier", () => {
  it("with control points on the diagonal is linear", () => {
    const e = cubicBezier(0.25, 0.25, 0.75, 0.75);
    for (const t of samples) expect(e(t)).toBeCloseTo(t, 6);
  });

  it("matches CSS 'ease' at reference points", () => {
    // Values computed from the CSS spec curve cubic-bezier(0.25, 0.1, 0.25, 1).
    const ease = cubicBezier(0.25, 0.1, 0.25, 1);
    expect(ease(0.25)).toBeCloseTo(0.4085, 3);
    expect(ease(0.5)).toBeCloseTo(0.8024, 3);
    expect(ease(0.75)).toBeCloseTo(0.9604, 3);
  });

  it("stays accurate on steep curves where Newton alone is unsafe", () => {
    const e = cubicBezier(0, 1, 0, 1); // vertical tangent at both ends in x
    for (const t of samples) {
      expect(Number.isFinite(e(t))).toBe(true);
      expect(e(t)).toBeGreaterThanOrEqual(0);
      expect(e(t)).toBeLessThanOrEqual(1);
    }
  });

  it("allows y overshoot but rejects x outside [0, 1]", () => {
    expect(() => cubicBezier(0.3, -0.5, 0.7, 1.5)).not.toThrow();
    expect(() => cubicBezier(1.2, 0, 0.5, 1)).toThrow(RangeError);
    expect(() => cubicBezier(0.5, Number.NaN, 0.5, 1)).toThrow(RangeError);
  });
});
