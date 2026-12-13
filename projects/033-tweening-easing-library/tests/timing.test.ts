import { describe, expect, it } from "vitest";
import { normalizeTiming, sampleTiming, totalDuration } from "../src/core/timing";
import { stagger } from "../src/core/stagger";
import { createRng } from "../src/core/rng";
import { easings } from "../src/core/easing";

describe("timing", () => {
  it("fills defaults", () => {
    expect(normalizeTiming({ duration: 2 })).toEqual({ duration: 2, delay: 0, repeat: 0, yoyo: false, repeatDelay: 0 });
  });

  it("rejects impossible timings", () => {
    expect(() => normalizeTiming({ duration: -1 })).toThrow(/duration/);
    expect(() => normalizeTiming({ duration: Number.NaN })).toThrow(/duration/);
    expect(() => normalizeTiming({ duration: 1, delay: -0.1 })).toThrow(/delay/);
    expect(() => normalizeTiming({ duration: 1, repeat: 1.5 })).toThrow(/repeat/);
    expect(() => normalizeTiming({ duration: 0, repeat: Infinity })).toThrow(/infinitely/);
  });

  it("totals delay, passes, and gaps", () => {
    expect(totalDuration(normalizeTiming({ duration: 1, delay: 0.5, repeat: 2, repeatDelay: 0.25 }))).toBe(4);
    expect(totalDuration(normalizeTiming({ duration: 1, repeat: Infinity }))).toBe(Infinity);
  });

  it("is not started during the delay", () => {
    const t = normalizeTiming({ duration: 1, delay: 0.5 });
    expect(sampleTiming(t, 0.25)).toEqual({ started: false, finished: false, iteration: 0, progress: 0 });
    expect(sampleTiming(t, 1)).toMatchObject({ started: true, progress: 0.5 });
  });

  it("counts iterations and flips odd passes when yoyo is on", () => {
    const t = normalizeTiming({ duration: 1, repeat: 3, yoyo: true });
    expect(sampleTiming(t, 0.25)).toMatchObject({ iteration: 0, progress: 0.25 });
    expect(sampleTiming(t, 1.25)).toMatchObject({ iteration: 1, progress: 0.75 });
    expect(sampleTiming(t, 2.25)).toMatchObject({ iteration: 2, progress: 0.25 });
  });

  it("holds at the end of a pass during repeatDelay", () => {
    const t = normalizeTiming({ duration: 1, repeat: 1, repeatDelay: 0.5 });
    expect(sampleTiming(t, 1.2)).toMatchObject({ iteration: 0, progress: 1, finished: false });
    expect(sampleTiming(t, 1.75)).toMatchObject({ iteration: 1, progress: 0.25 });
  });

  it("snaps exactly to the final frame, which is the start for an odd yoyo count", () => {
    expect(sampleTiming(normalizeTiming({ duration: 0.1, repeat: 2 }), 99)).toMatchObject({ finished: true, progress: 1 });
    expect(sampleTiming(normalizeTiming({ duration: 1, repeat: 1, yoyo: true }), 2)).toMatchObject({
      finished: true,
      iteration: 1,
      progress: 0,
    });
  });

  it("finishes a zero-duration timing as soon as it starts", () => {
    expect(sampleTiming(normalizeTiming({ duration: 0 }), 0)).toMatchObject({ started: true, finished: true, progress: 1 });
  });

  it("never finishes when repeating forever", () => {
    const t = normalizeTiming({ duration: 0.5, repeat: Infinity, yoyo: true });
    expect(sampleTiming(t, 1_000_000.75)).toMatchObject({ finished: false, progress: 0.5 });
  });
});

describe("stagger", () => {
  it("sweeps from the start or the end", () => {
    expect(stagger(4, 0.1, { from: "start" }).map((d) => +d.toFixed(6))).toEqual([0, 0.1, 0.2, 0.3]);
    expect(stagger(4, 0.1, { from: "end" }).map((d) => +d.toFixed(6))).toEqual([0.3, 0.2, 0.1, 0]);
  });

  it("ripples out from the center or a chosen index", () => {
    expect(stagger(5, 1, { from: "center" })).toEqual([2, 1, 0, 1, 2]);
    expect(stagger(4, 1, { from: "center" })).toEqual([1.5, 0.5, 0.5, 1.5]);
    expect(stagger(4, 1, { from: 1 })).toEqual([1, 0, 1, 2]);
  });

  it("closes in from the edges", () => {
    expect(stagger(5, 1, { from: "edges" })).toEqual([0, 1, 2, 1, 0]);
  });

  it("shapes the spread with an easing", () => {
    expect(stagger(3, 1, { ease: easings.quadIn })).toEqual([0, 0.5, 2]);
  });

  it("random order is a seeded permutation of the evenly spaced delays", () => {
    const a = stagger(8, 1, { from: "random", rng: createRng(7) });
    const b = stagger(8, 1, { from: "random", rng: createRng(7) });
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(a).not.toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("handles tiny groups and rejects bad input", () => {
    expect(stagger(0, 1)).toEqual([]);
    expect(stagger(1, 1, { from: "center" })).toEqual([0]);
    expect(() => stagger(3, 1, { from: "random" })).toThrow(/rng/);
    expect(() => stagger(3, 1, { from: 3 })).toThrow(/out of range/);
    expect(() => stagger(-1, 1)).toThrow(RangeError);
    expect(() => stagger(3, -1)).toThrow(RangeError);
  });
});

describe("rng", () => {
  it("is deterministic per seed and in [0, 1)", () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 1000; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(() => createRng(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
