import { describe, expect, it } from "vitest";
import { createMover, DEFAULT_WANDER, distance, mulberry32, steer, vec, Wanderer, wrapAngle, type LocomotionSpec } from "../src/core";

const spec: LocomotionSpec = {
  maxSpeed: 100,
  acceleration: 400,
  maxTurnRate: 2,
  minTurnRadius: 20,
  pivotRate: 0.5,
  stopRadius: 5,
  swayAmplitude: 0,
  swayWavelength: 100,
};
const dt = 1 / 120;

describe("steer", () => {
  it("turns no faster than maxTurnRate", () => {
    let state = createMover(vec(0, 0), 0);
    for (let i = 0; i < 30; i++) {
      const next = steer(state, vec(-100, 1), spec, dt);
      expect(Math.abs(wrapAngle(next.heading - state.heading))).toBeLessThanOrEqual(2 * dt + 1e-12);
      state = next;
    }
  });

  it("never curves tighter than minTurnRadius, except for a slow pivot", () => {
    let state = { ...createMover(vec(0, 0), 0), speed: 30 };
    for (let i = 0; i < 240; i++) {
      const next = steer(state, vec(-5, 5), spec, dt);
      const allowed = Math.max(0.5, state.speed / 20) * dt;
      expect(Math.abs(wrapAngle(next.heading - state.heading))).toBeLessThanOrEqual(allowed + 1e-12);
      state = next;
    }
  });

  it("pivots on the spot toward a target beside it", () => {
    let state = createMover(vec(0, 0), 0);
    state = steer(state, vec(0, 30), spec, 0.5);
    expect(state.heading).toBeCloseTo(0.25);
    expect(state.speed).toBeCloseTo(0);
  });

  it("arrives and comes to rest inside the stop radius", () => {
    let state = createMover(vec(0, 0), 0);
    for (let i = 0; i < 600; i++) state = steer(state, vec(200, 40), spec, dt);
    expect(distance(state.position, vec(200, 40))).toBeLessThan(spec.stopRadius + 1);
    expect(state.speed).toBeLessThan(1);
  });

  it("slows down to turn toward a target behind it", () => {
    let ahead = createMover(vec(0, 0), 0);
    let behind = createMover(vec(0, 0), 0);
    for (let i = 0; i < 60; i++) {
      ahead = steer(ahead, vec(500, 0), spec, dt);
      behind = steer(behind, vec(-500, 0), spec, dt);
    }
    expect(behind.travelled).toBeLessThan(ahead.travelled * 0.6);
  });

  it("decelerates with no target", () => {
    let state = { ...createMover(vec(0, 0), 0), speed: 100 };
    state = steer(state, null, spec, 0.1);
    expect(state.speed).toBeCloseTo(60);
  });

  it("sways with distance travelled, not with time", () => {
    const swaying = { ...spec, swayAmplitude: 0.5 };
    let still = createMover(vec(0, 0), 0);
    for (let i = 0; i < 100; i++) still = steer(still, null, swaying, dt);
    expect(still.facing).toBe(0);

    let moving = createMover(vec(0, 0), 0);
    const facings: number[] = [];
    for (let i = 0; i < 240; i++) {
      moving = steer(moving, vec(10_000, 0), swaying, dt);
      facings.push(moving.facing);
    }
    expect(Math.max(...facings)).toBeGreaterThan(0.4);
    expect(Math.min(...facings)).toBeLessThan(-0.4);
  });
});

describe("Wanderer", () => {
  const arena = { width: 400, height: 300, margin: 40 };

  it("picks targets inside the arena margins", () => {
    const wanderer = new Wanderer(mulberry32(3), arena);
    for (let i = 0; i < 2000; i++) {
      const t = wanderer.next(vec(-1000, -1000), 0.1);
      if (t) {
        expect(t.x).toBeGreaterThanOrEqual(40);
        expect(t.x).toBeLessThanOrEqual(360);
        expect(t.y).toBeGreaterThanOrEqual(40);
        expect(t.y).toBeLessThanOrEqual(260);
      }
    }
  });

  it("rests after reaching a target, then moves on", () => {
    const wanderer = new Wanderer(mulberry32(4), arena);
    const first = wanderer.next(vec(0, 0), dt)!;
    expect(wanderer.next(first, dt)).toBeNull();
    let next: ReturnType<Wanderer["next"]> = null;
    for (let t = 0; t <= DEFAULT_WANDER.restMax + dt && !next; t += dt) next = wanderer.next(first, dt);
    expect(next).not.toBeNull();
    expect(next).not.toEqual(first);
  });

  it("is reproducible from a seed", () => {
    const run = () => {
      const w = new Wanderer(mulberry32(5), arena);
      return Array.from({ length: 50 }, () => w.next(vec(200, 150), 0.5));
    };
    expect(run()).toEqual(run());
  });
});

describe("steer, arriving", () => {
  it("reaches targets in every direction instead of orbiting them", () => {
    const rng = mulberry32(12);
    for (let trial = 0; trial < 200; trial++) {
      let state = { ...createMover(vec(0, 0), rng() * 7), speed: rng() * 100 };
      const target = vec(rng() * 200 - 100, rng() * 200 - 100);
      for (let i = 0; i < 120 * 8; i++) state = steer(state, target, spec, dt);
      expect(distance(state.position, target)).toBeLessThanOrEqual(spec.stopRadius * 2 + 1);
      expect(state.speed).toBeLessThan(1);
    }
  });
});
