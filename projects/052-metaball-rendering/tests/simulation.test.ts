import { describe, expect, it } from "vitest";
import { DEFAULT_LAMP, FULL_SIZE_BLOBS, FixedStepper, LavaLamp, Rng, WAX_RAMP, lampConfigFor, type LampConfig } from "../src/core";

const DT = 1 / 120;
const run = (lamp: LavaLamp, seconds: number, stir?: Parameters<LavaLamp["step"]>[1]) => {
  for (let i = 0; i < seconds / DT; i++) lamp.step(DT, stir);
};
const calm: LampConfig = { ...DEFAULT_LAMP, wobble: 0 };

describe("LavaLamp", () => {
  it("is deterministic for a seed", () => {
    const a = new LavaLamp(DEFAULT_LAMP, 20, new Rng(7));
    const b = new LavaLamp(DEFAULT_LAMP, 20, new Rng(7));
    run(a, 10);
    run(b, 10);
    expect(a.blobs).toEqual(b.blobs);
    const c = new LavaLamp(DEFAULT_LAMP, 20, new Rng(8));
    run(c, 10);
    expect(c.blobs).not.toEqual(a.blobs);
  });

  it("keeps every blob inside the glass, even when stirred hard", () => {
    const lamp = new LavaLamp(DEFAULT_LAMP, 60, new Rng(3));
    run(lamp, 20, { x: 1, y: 1, strength: 1 });
    run(lamp, 5, { x: 8, y: 4.5, strength: -1 });
    for (const b of lamp.blobs) {
      expect(b.x).toBeGreaterThanOrEqual(b.radius);
      expect(b.x).toBeLessThanOrEqual(DEFAULT_LAMP.width - b.radius);
      expect(b.y).toBeGreaterThanOrEqual(b.radius);
      expect(b.y).toBeLessThanOrEqual(DEFAULT_LAMP.height - b.radius);
      expect(Number.isFinite(b.vx) && Number.isFinite(b.vy)).toBe(true);
    }
  });

  const blob = (x: number, y: number, temperature = 0.5) => ({ x, y, vx: 0, vy: 0, radius: 0.6, temperature });

  it("makes hot wax rise and cold wax sink", () => {
    const hot = LavaLamp.withBlobs(calm, [blob(8, 7, 1)], new Rng(1));
    run(hot, 0.5);
    expect(hot.blobs[0]!.vy).toBeLessThan(0);
    const cold = LavaLamp.withBlobs(calm, [blob(8, 4.5, 0)], new Rng(1));
    run(cold, 0.5);
    expect(cold.blobs[0]!.vy).toBeGreaterThan(0);
  });

  it("heats wax at the heater, cools it at the cap, and insulates the middle", () => {
    const still = { ...calm, buoyancy: 0 };
    const lamp = LavaLamp.withBlobs(still, [blob(3, 8.3, 0.2), blob(8, 0.7, 0.8), blob(13, 4.5, 0.6)], new Rng(1));
    run(lamp, 2);
    expect(lamp.blobs[0]!.temperature).toBeGreaterThan(0.5);
    expect(lamp.blobs[1]!.temperature).toBeLessThan(0.5);
    expect(lamp.blobs[2]!.temperature).toBe(0.6);
  });

  it("circulates: a blob keeps travelling between heater and cap", () => {
    const lamp = new LavaLamp(DEFAULT_LAMP, 1, new Rng(11));
    let trips = 0;
    let lastEnd: "top" | "bottom" | null = null;
    for (let i = 0; i < 120 / DT; i++) {
      lamp.step(DT);
      const y = lamp.blobs[0]!.y / DEFAULT_LAMP.height;
      const end = y < 0.3 ? "top" : y > 0.7 ? "bottom" : null;
      if (end && end !== lastEnd) {
        if (lastEnd) trips++;
        lastEnd = end;
      }
    }
    expect(trips).toBeGreaterThanOrEqual(4);
  });

  it("pulls blobs toward a positive stir and pushes them from a negative one", () => {
    const still = { ...calm, buoyancy: 0 };
    const pull = LavaLamp.withBlobs(still, [blob(6, 4.5)], new Rng(2));
    pull.step(DT, { x: 8, y: 4.5, strength: 1 });
    expect(pull.blobs[0]!.vx).toBeGreaterThan(0);
    const push = LavaLamp.withBlobs(still, [blob(6, 4.5)], new Rng(2));
    push.step(DT, { x: 8, y: 4.5, strength: -1 });
    expect(push.blobs[0]!.vx).toBeLessThan(0);
  });

  it("separates blobs that sit on top of each other", () => {
    const lamp = LavaLamp.withBlobs({ ...calm, buoyancy: 0 }, [blob(8, 4.5), blob(8.05, 4.5)], new Rng(5));
    run(lamp, 1);
    expect(Math.abs(lamp.blobs[1]!.x - lamp.blobs[0]!.x)).toBeGreaterThan(0.2);
  });

  it("copies the blobs it is given and rejects invalid ones", () => {
    const start = [blob(8, 4.5)];
    const lamp = LavaLamp.withBlobs(calm, start, new Rng(1));
    run(lamp, 1);
    expect(start[0]!.x).toBe(8);
    expect(() => LavaLamp.withBlobs(calm, [{ ...blob(1, 1), vx: NaN }], new Rng(1))).toThrow(RangeError);
  });

  it("grows and shrinks to the requested count, keeping existing blobs", () => {
    const lamp = new LavaLamp(DEFAULT_LAMP, 5, new Rng(4));
    const first = { ...lamp.blobs[0]! };
    lamp.setCount(12);
    expect(lamp.blobs).toHaveLength(12);
    lamp.setCount(3);
    expect(lamp.blobs).toHaveLength(3);
    expect(lamp.blobs[0]).toEqual(first);
    expect(() => lamp.setCount(-1)).toThrow(RangeError);
  });

  it("does nothing for dt = 0 and rejects invalid dt", () => {
    const lamp = new LavaLamp(DEFAULT_LAMP, 4, new Rng(9));
    const before = lamp.blobs.map((b) => ({ ...b }));
    lamp.step(0);
    expect(lamp.blobs).toEqual(before);
    expect(() => lamp.step(-1)).toThrow(RangeError);
    expect(() => lamp.step(NaN)).toThrow(RangeError);
  });

  it("validates its configuration", () => {
    expect(() => new LavaLamp({ ...DEFAULT_LAMP, width: 0 }, 1, new Rng(1))).toThrow(RangeError);
    expect(() => new LavaLamp({ ...DEFAULT_LAMP, minRadius: 2, maxRadius: 1 }, 1, new Rng(1))).toThrow(RangeError);
    expect(() => new LavaLamp({ ...DEFAULT_LAMP, maxRadius: 5 }, 1, new Rng(1))).toThrow(RangeError);
  });

  it("colours balls by temperature", () => {
    const lamp = new LavaLamp(DEFAULT_LAMP, 3, new Rng(6));
    lamp.toBalls().forEach((ball, i) => {
      expect(ball.color).toEqual(WAX_RAMP.at(lamp.blobs[i]!.temperature));
      expect(ball.weight).toBe(1);
    });
  });
});

describe("lampConfigFor", () => {
  it("keeps full-size blobs up to the reference count", () => {
    expect(lampConfigFor(FULL_SIZE_BLOBS)).toEqual(DEFAULT_LAMP);
  });

  it("shrinks blobs so total wax area stays constant", () => {
    const small = lampConfigFor(4 * FULL_SIZE_BLOBS);
    expect(small.maxRadius).toBeCloseTo(DEFAULT_LAMP.maxRadius / 2, 12);
    expect(small.minRadius).toBeCloseTo(DEFAULT_LAMP.minRadius / 2, 12);
    expect(() => lampConfigFor(0)).toThrow(RangeError);
  });
});

describe("FixedStepper", () => {
  it("runs whole steps and carries the remainder", () => {
    const s = new FixedStepper(0.01);
    const seen: number[] = [];
    expect(s.advance(0.025, (dt) => seen.push(dt))).toBe(2);
    expect(s.advance(0.006, (dt) => seen.push(dt))).toBe(1);
    expect(seen).toEqual([0.01, 0.01, 0.01]);
  });

  it("caps the steps per frame instead of spiralling", () => {
    const s = new FixedStepper(0.01, 4);
    expect(s.advance(1, () => {})).toBe(4);
    expect(s.advance(0, () => {})).toBe(1);
  });

  it("rejects bad input", () => {
    expect(() => new FixedStepper(0)).toThrow(RangeError);
    expect(() => new FixedStepper(0.1, 0)).toThrow(RangeError);
    expect(() => new FixedStepper(0.1).advance(-1, () => {})).toThrow(RangeError);
  });
});
