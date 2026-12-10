/**
 * Stress and fuzz tests: long runs with random input must keep the world's
 * invariants intact, and a crowded world must stay inside a frame budget.
 */
import { describe, expect, it } from "vitest";
import { EventBus, mulberry32, randInt } from "../../src/engine";
import { createWorld, makeRock, updateWorld, type ShipControls, type World } from "../../src/game/world";
import type { GameEvents } from "../../src/game/types";
import { DT, testConfig } from "./helpers";

function checkInvariants(world: World): void {
  const { cfg } = world;
  expect(world.bullets.activeCount).toBeLessThanOrEqual(cfg.maxBullets);
  expect(world.particles.activeCount).toBeLessThanOrEqual(cfg.maxParticles);
  expect(world.lives).toBeGreaterThanOrEqual(0);
  const ids = new Set(world.rocks.map((r) => r.id));
  expect(ids.size).toBe(world.rocks.length);
  for (const r of world.rocks) {
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x).toBeLessThan(cfg.width);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeLessThan(cfg.height);
  }
  expect(Number.isFinite(world.ship.x) && Number.isFinite(world.ship.y)).toBe(true);
}

describe("stress", () => {
  it.each([1, 2, 3, 4, 5])("keeps invariants across 20k random-input steps (seed %i)", (seed) => {
    const rng = mulberry32(seed);
    const inputRng = mulberry32(seed * 7919);
    const bus = new EventBus<GameEvents>();
    let destroyed = 0;
    let scored = 0;
    bus.on("rockDestroyed", ({ points }) => {
      destroyed++;
      scored += points;
    });
    const world = createWorld(testConfig({ startLives: 50 }), rng, bus);
    let controls: ShipControls = { turn: 0, thrust: false, fire: false };
    for (let step = 0; step < 20_000; step++) {
      if (step % 15 === 0) {
        controls = { turn: (randInt(inputRng, 3) - 1) as -1 | 0 | 1, thrust: inputRng() < 0.4, fire: inputRng() < 0.7 };
      }
      updateWorld(world, controls, DT, rng, bus);
      bus.flush();
      if (step % 500 === 0) checkInvariants(world);
    }
    checkInvariants(world);
    expect(destroyed).toBeGreaterThan(0);
    expect(world.score).toBe(scored); // every point is accounted for by an event
  });

  it("updates a world with 2,000 rocks and full pools within a 60 Hz budget", () => {
    const cfg = testConfig({ maxBullets: 64, maxParticles: 4096 });
    const rng = mulberry32(11);
    const bus = new EventBus<GameEvents>();
    const world = createWorld(cfg, rng, bus);
    world.ship.invulnerable = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 2000; i++) world.rocks.push(makeRock(world, 1, rng() * cfg.width, rng() * cfg.height, rng));

    const steps = 120;
    const t0 = performance.now();
    for (let i = 0; i < steps; i++) {
      updateWorld(world, { turn: 1, thrust: false, fire: true }, DT, rng, bus);
      bus.flush();
    }
    const perStepMs = (performance.now() - t0) / steps;
    // Generous bound so slow CI machines pass; typical is well under 1 ms.
    expect(perStepMs).toBeLessThan(16);
    checkInvariants(world);
  });
});
