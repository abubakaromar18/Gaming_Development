import { describe, expect, it } from "vitest";
import { bezierEase, buildTrack, sampleTrack, type Curve } from "../src/core/track";

const track = (curve: Curve, keys: [number, number][], closed = false) =>
  buildTrack(keys.map(([time, value]) => ({ time, value, curve })), closed);

const velocity = (t: ReturnType<typeof track>, at: number) => (sampleTrack(t, at + 1e-6) - sampleTrack(t, at)) / 1e-6;

describe("keyframe interpolation", () => {
  it.each<Curve>(["linear", "stepped", "smooth", [0.4, 0, 0.2, 1]])("passes through every key (%s)", (curve) => {
    const keys: [number, number][] = [[0, 3], [0.2, -1], [0.7, 8], [1, 2]];
    const t = track(curve, keys);
    for (const [time, value] of keys) expect(sampleTrack(t, time)).toBeCloseTo(value, 9);
  });

  it("holds the end values outside the key range", () => {
    const t = track("linear", [[0.5, 3], [1, 7]]);
    expect(sampleTrack(t, 0)).toBe(3);
    expect(sampleTrack(t, 9)).toBe(7);
  });

  it("holds stepped keys until the next one", () => {
    const t = track("stepped", [[0, 1], [1, 5]]);
    expect(sampleTrack(t, 0.999)).toBe(1);
    expect(sampleTrack(t, 1)).toBe(5);
  });

  it("finds the right segment among many keys", () => {
    const t = track("linear", Array.from({ length: 1001 }, (_, i) => [i, i * i]));
    expect(sampleTrack(t, 700.5)).toBeCloseTo((700 ** 2 + 701 ** 2) / 2, 6);
  });

  it("keeps velocity continuous across smooth keys, where linear does not", () => {
    const keys: [number, number][] = [[0, 0], [0.3, 4], [1, 1]];
    const jump = (curve: Curve) => Math.abs(velocity(track(curve, keys), 0.3) - velocity(track(curve, keys), 0.3 - 2e-6));
    expect(jump("smooth")).toBeLessThan(0.01);
    expect(jump("linear")).toBeGreaterThan(10);
  });

  it("keeps velocity continuous across a loop seam, even when the track gains a full turn", () => {
    for (const end of [0, 360]) {
      const t = track("smooth", [[0, 0], [0.4, 50], [1, end]], true);
      expect(velocity(t, 0)).toBeCloseTo(velocity(t, 1 - 2e-6), 1);
    }
  });
});

describe("bezier easing", () => {
  it("agrees with the known CSS ease-in-out midpoint and stays symmetric", () => {
    const easeInOut = [0.42, 0, 0.58, 1] as const;
    expect(bezierEase(easeInOut, 0.5)).toBeCloseTo(0.5, 6);
    expect(bezierEase(easeInOut, 0.2) + bezierEase(easeInOut, 0.8)).toBeCloseTo(1, 5);
  });

  it("is the identity when the handles lie on the diagonal", () => {
    for (let u = 0; u <= 1; u += 0.05) expect(bezierEase([0.25, 0.25, 0.75, 0.75], u)).toBeCloseTo(u, 5);
  });

  it("solves extreme handles, where plain Newton iteration diverges", () => {
    let previous = 0;
    for (let i = 1; i <= 200; i++) {
      const y = bezierEase([1, 0, 0, 1], i / 200);
      expect(y).toBeGreaterThanOrEqual(previous);
      previous = y;
    }
    expect(previous).toBe(1);
  });
});
