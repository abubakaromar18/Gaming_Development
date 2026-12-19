import { describe, expect, it } from "vitest";
import {
  chainLength,
  Creature,
  distance,
  isFiniteVec,
  LIZARD,
  mulberry32,
  SNAKE,
  SPECIES,
  vec,
  Wanderer,
  type CreatureSpec,
  type Vec2,
} from "../src/core";
import { segmentLengths, simulate, STEP } from "./helpers";

const ARENA = { width: 960, height: 540, margin: 60 };
const LEGGED = SPECIES.filter((s) => s.legs.length > 0).map((s) => [s.name, s] as const);

function wander(spec: CreatureSpec, seed: number): { creature: Creature; target: () => Vec2 | null } {
  const creature = new Creature(spec, vec(480, 270), 0);
  const wanderer = new Wanderer(mulberry32(seed), ARENA);
  return { creature, target: () => wanderer.next(creature.position, STEP) };
}

describe("Creature", () => {
  it("rejects a non-positive or non-finite dt", () => {
    const creature = new Creature(LIZARD, vec(0, 0), 0);
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => creature.update(null, dt)).toThrow(RangeError);
  });

  it("starts with every foot at rest under the body", () => {
    const creature = new Creature(LIZARD, vec(100, 100), 1);
    creature.legFrames().forEach((frame, i) => expect(distance(creature.legs[i]!.foot, frame.rest)).toBeCloseTo(0));
  });

  it("walks to a target and stops there", () => {
    const creature = new Creature(LIZARD, vec(100, 100), 0);
    simulate(creature, 6, () => vec(600, 400));
    expect(distance(creature.position, vec(600, 400))).toBeLessThan(LIZARD.locomotion.stopRadius * 1.5);
    expect(creature.speed).toBeLessThan(1);
  });

  it.each(LEGGED)("%s: planted feet never slide", (_, spec) => {
    const { creature, target } = wander(spec, 11);
    let before = creature.legs.map((leg) => leg.foot);
    let planted = 0;
    simulate(creature, 30, target, () => {
      creature.legs.forEach((leg, i) => {
        if (!leg.stepping && before[i] && distance(before[i]!, leg.landing) < 1e-9) {
          expect(leg.foot).toEqual(before[i]);
          planted++;
        }
      });
      before = creature.legs.map((leg) => leg.foot);
    });
    expect(planted).toBeGreaterThan(1000);
  });

  it.each(LEGGED)("%s: feet stay within reach of their hips", (_, spec) => {
    for (const seed of [1, 2, 3]) {
      const { creature, target } = wander(spec, seed);
      simulate(creature, 40, target, () => {
        for (const leg of creature.legs) {
          expect(distance(leg.joints[0]!, leg.foot)).toBeLessThanOrEqual(chainLength(leg.spec.segments) * 1.01);
        }
      });
    }
  });

  it.each(LEGGED)("%s: walks in gait, with one group in the air at a time", (_, spec) => {
    const { creature, target } = wander(spec, 5);
    let ticks = 0;
    let mixed = 0;
    let steps = 0;
    const wasStepping = creature.legs.map(() => false);
    simulate(creature, 60, target, () => {
      ticks++;
      if (new Set(creature.legs.filter((leg) => leg.stepping).map((leg) => leg.spec.group)).size > 1) mixed++;
      creature.legs.forEach((leg, i) => {
        if (leg.stepping && !wasStepping[i]) steps++;
        wasStepping[i] = leg.stepping;
      });
    });
    expect(steps).toBeGreaterThan(creature.legs.length * 50);
    // Strain and emergency steps may break the pattern in the hardest turns.
    expect(mixed / ticks).toBeLessThan(0.01);
  });

  it("alternates diagonal pairs when trotting in a straight line", () => {
    const creature = new Creature(LIZARD, vec(0, 0), 0);
    const lifts: number[][] = [];
    const was = creature.legs.map(() => false);
    simulate(creature, 4, () => vec(100_000, 0), (time) => {
      const lifted = creature.legs.flatMap((leg, i) => (leg.stepping && !was[i] ? [i] : []));
      creature.legs.forEach((leg, i) => (was[i] = leg.stepping));
      if (time > 1 && lifted.length > 0) lifts.push(lifted);
    });
    // Legs 0 and 3 (front-left, hind-right) are group 0; 1 and 2 are group 1.
    const groupOf = (i: number) => LIZARD.legs[i]!.group;
    for (const lift of lifts) expect(new Set(lift.map(groupOf)).size).toBe(1);
    const order = lifts.map((lift) => groupOf(lift[0]!)).filter((g, i, all) => i === 0 || g !== all[i - 1]);
    expect(order.length).toBeGreaterThan(10);
  });

  it("tidies its feet back under the body after stopping", () => {
    const creature = new Creature(LIZARD, vec(100, 270), 0);
    simulate(creature, 3, (t) => (t < 1.5 ? vec(100 + t * 400, 270 + Math.sin(t * 5) * 80) : null));
    const { stepThreshold, settleFraction } = LIZARD.gait!;
    creature.legFrames().forEach((frame, i) => {
      expect(creature.legs[i]!.stepping).toBe(false);
      expect(distance(creature.legs[i]!.foot, frame.rest)).toBeLessThanOrEqual(stepThreshold * settleFraction);
    });
  });

  it("slithers: the head's sway travels down the body as a wave", () => {
    const snake = new Creature(SNAKE, vec(0, 270), 0);
    simulate(snake, 6, () => vec(100_000, 270));
    const raw = snake.spine.joints.map((j) => j.y);
    const mean = raw.reduce((sum, y) => sum + y, 0) / raw.length;
    const ys = raw.map((y) => y - mean);
    // The body weaves back and forth across its average line several times.
    const crossings = ys.slice(1).filter((y, i) => Math.sign(y) !== Math.sign(ys[i]!)).length;
    expect(crossings).toBeGreaterThanOrEqual(3);
    for (const len of segmentLengths(snake.spine.joints)) expect(len).toBeCloseTo(SNAKE.spacing, 9);
  });

  it("is deterministic for the same inputs", () => {
    const run = () => {
      const { creature, target } = wander(LIZARD, 21);
      simulate(creature, 20, target);
      return [...creature.spine.joints, ...creature.legs.flatMap((leg) => leg.joints)];
    };
    expect(run()).toEqual(run());
  });

  it("stays finite when dragged around by an erratic pointer", () => {
    const rng = mulberry32(77);
    for (const spec of SPECIES) {
      const creature = new Creature(spec, vec(480, 270), 0);
      let pointer = vec(480, 270);
      simulate(creature, 30, () => {
        if (rng() < 0.05) pointer = vec(rng() * 960, rng() * 540);
        return rng() < 0.1 ? null : pointer;
      });
      expect(creature.outline().every(isFiniteVec)).toBe(true);
      expect(creature.legs.every((leg) => leg.joints.every(isFiniteVec))).toBe(true);
    }
  });
});
