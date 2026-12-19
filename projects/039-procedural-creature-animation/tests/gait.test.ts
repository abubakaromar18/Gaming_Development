import { describe, expect, it } from "vitest";
import { chooseSteps, Leg, vec, type GaitLeg, type LegSpec } from "../src/core";

const rules = { threshold: 10, joinFraction: 0.5, emergencyFactor: 3 };
const leg = (group: number, stretch: number, stepping = false, strained = false): GaitLeg => ({ group, stretch, stepping, strained });

describe("chooseSteps", () => {
  it("does nothing while every foot is close enough", () => {
    expect(chooseSteps([leg(0, 9), leg(1, 5)], rules)).toEqual([]);
  });

  it("lifts the most stretched group, bringing along partners past the join fraction", () => {
    const legs = [leg(0, 12), leg(1, 14), leg(1, 6), leg(0, 11), leg(1, 4)];
    expect(chooseSteps(legs, rules)).toEqual([1, 2]);
  });

  it("waits while another leg is in the air", () => {
    expect(chooseSteps([leg(0, 2, true), leg(1, 25)], rules)).toEqual([]);
  });

  it("overrides the groups for a badly stranded foot", () => {
    expect(chooseSteps([leg(0, 2, true), leg(1, 31)], rules)).toEqual([1]);
  });

  it("lets a strained leg step out of turn", () => {
    expect(chooseSteps([leg(0, 2, true), leg(1, 8, false, true)], rules)).toEqual([1]);
  });

  it("never re-lifts a leg already stepping", () => {
    expect(chooseSteps([leg(0, 50, true)], rules)).toEqual([]);
  });
});

const spec: LegSpec = {
  anchor: 0,
  side: 1,
  segments: [10, 10],
  hip: 0,
  rest: { forward: 0, outward: 12 },
  knee: "back",
  group: 0,
};
const shape = { duration: 0.2, height: 4 };

describe("Leg", () => {
  it("keeps a planted foot fixed in the world while the hip moves", () => {
    const l = new Leg(spec, vec(0, 0), vec(0, 12));
    for (let x = 0; x < 8; x++) {
      l.advance(1 / 60, shape);
      l.pose(vec(x, 0));
      expect(l.foot).toEqual(vec(0, 12));
    }
  });

  it("lands exactly on its target after one step duration, highest at mid-stride", () => {
    const l = new Leg(spec, vec(0, 0), vec(0, 12));
    l.beginStep(vec(10, 12));
    let peak = 0;
    let peakAt = 0;
    for (let i = 1; i <= 20; i++) {
      l.advance(0.01, shape);
      if (l.lift > peak) [peak, peakAt] = [l.lift, i];
    }
    expect(l.stepping).toBe(false);
    expect(l.foot).toEqual(vec(10, 12));
    expect(l.lift).toBe(0);
    expect(peak).toBeCloseTo(4);
    expect(peakAt).toBe(10);
  });

  it("bends elbows and knees opposite ways on each side", () => {
    const sign = (s: Partial<LegSpec>) => new Leg({ ...spec, ...s }, vec(0, 0), vec(0, 12)).bendSign;
    expect(sign({ side: 1, knee: "back" })).toBe(1);
    expect(sign({ side: -1, knee: "back" })).toBe(-1);
    expect(sign({ side: 1, knee: "forward" })).toBe(-1);
  });
});
