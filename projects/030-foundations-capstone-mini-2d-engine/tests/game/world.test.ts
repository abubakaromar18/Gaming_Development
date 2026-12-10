import { describe, expect, it } from "vitest";
import { mulberry32, wrappedDistanceSq } from "../../src/engine";
import { generateRockShapes } from "../../src/game/assets";
import { createWorld, NO_CONTROLS, updateWorld, type World } from "../../src/game/world";
import { DT, placeRock, RecordingSink, testConfig } from "./helpers";

function emptyWorld(overrides = {}) {
  const cfg = testConfig(overrides);
  const rng = mulberry32(7);
  const sink = new RecordingSink();
  const world = createWorld(cfg, rng, sink);
  world.rocks = [];
  world.ship.invulnerable = 0;
  return { world, rng, sink, cfg };
}

function run(world: World, steps: number, controls = NO_CONTROLS, rng = mulberry32(1), sink = new RecordingSink()) {
  for (let i = 0; i < steps; i++) updateWorld(world, controls, DT, rng, sink);
  return sink;
}

describe("world setup", () => {
  it("starts wave 1 with large rocks spawned away from the ship", () => {
    const cfg = testConfig();
    const sink = new RecordingSink();
    const world = createWorld(cfg, mulberry32(3), sink);
    expect(world.wave).toBe(1);
    expect(world.rocks).toHaveLength(cfg.baseRocks);
    expect(world.rocks.every((r) => r.size === 3)).toBe(true);
    for (const r of world.rocks) {
      expect(wrappedDistanceSq(r.x, r.y, world.ship.x, world.ship.y, cfg.width, cfg.height)).toBeGreaterThanOrEqual((cfg.ship.safeRadius * 1.5) ** 2);
    }
    expect(sink.of("waveStarted")).toEqual([{ wave: 1, rocks: cfg.baseRocks }]);
  });
});

describe("ship movement", () => {
  it("thrusts along its heading, turns, and is slowed by drag", () => {
    const { world } = emptyWorld();
    const startY = world.ship.y;
    run(world, 30, { turn: 0, thrust: true, fire: false });
    expect(world.ship.vy).toBeLessThan(0); // heading is up (−y)
    expect(world.ship.y).toBeLessThan(startY);
    const speed = Math.hypot(world.ship.vx, world.ship.vy);
    run(world, 120);
    expect(Math.hypot(world.ship.vx, world.ship.vy)).toBeLessThan(speed * 0.5);

    const before = world.ship.angle;
    run(world, 10, { turn: 1, thrust: false, fire: false });
    expect(world.ship.angle).toBeCloseTo(before + world.cfg.ship.turnSpeed * DT * 10);
  });

  it("caps speed and wraps around screen edges", () => {
    const { world, cfg } = emptyWorld();
    run(world, 600, { turn: 0, thrust: true, fire: false });
    expect(Math.hypot(world.ship.vx, world.ship.vy)).toBeLessThanOrEqual(cfg.ship.maxSpeed + 1e-9);
    expect(world.ship.y).toBeGreaterThanOrEqual(0);
    expect(world.ship.y).toBeLessThan(cfg.height);
  });
});

describe("shooting", () => {
  it("respects the fire interval and the bullet pool limit", () => {
    const { world, cfg } = emptyWorld({ maxBullets: 3 });
    const sink = run(world, 120, { turn: 0, thrust: false, fire: true });
    expect(world.bullets.activeCount).toBeLessThanOrEqual(3);
    // 2 s of firing at 0.16 s intervals, but bullets live 0.9 s and only 3 fit.
    const shots = sink.of("shotFired").length;
    expect(shots).toBeGreaterThan(3);
    expect(shots).toBeLessThanOrEqual(Math.ceil(2 / cfg.ship.fireInterval));
  });

  it("expires bullets after their lifetime", () => {
    const { world, cfg } = emptyWorld();
    run(world, 1, { turn: 0, thrust: false, fire: true });
    expect(world.bullets.activeCount).toBe(1);
    run(world, Math.ceil(cfg.ship.bulletLife / DT) + 1);
    expect(world.bullets.activeCount).toBe(0);
  });

  it("splits a large rock into two medium rocks and scores it", () => {
    const { world, cfg } = emptyWorld();
    placeRock(world, 3, world.ship.x, world.ship.y - 100);
    const sink = new RecordingSink();
    updateWorld(world, { turn: 0, thrust: false, fire: true }, DT, mulberry32(1), sink);
    run(world, 30, NO_CONTROLS, mulberry32(1), sink);
    expect(sink.of("rockDestroyed")).toEqual([expect.objectContaining({ size: 3, points: cfg.rocks.points[3] })]);
    expect(world.rocks.map((r) => r.size)).toEqual([2, 2]);
    expect(world.score).toBe(cfg.rocks.points[3]);
    expect(world.particles.activeCount).toBeGreaterThan(0);
  });

  it("removes small rocks entirely and lets one bullet hit only one rock", () => {
    const { world, cfg } = emptyWorld();
    placeRock(world, 1, world.ship.x, world.ship.y - 60);
    placeRock(world, 1, world.ship.x, world.ship.y - 61);
    const sink = new RecordingSink();
    updateWorld(world, { turn: 0, thrust: false, fire: true }, DT, mulberry32(1), sink);
    run(world, 20, NO_CONTROLS, mulberry32(1), sink);
    expect(sink.of("rockDestroyed")).toHaveLength(1);
    expect(world.rocks).toHaveLength(1);
    expect(world.score).toBe(cfg.rocks.points[1]);
  });
});

describe("lives, respawn, and waves", () => {
  it("loses a life on collision, then respawns invulnerable once the centre is clear", () => {
    const { world, cfg } = emptyWorld();
    const rock = placeRock(world, 3, world.ship.x + 20, world.ship.y);
    const sink = run(world, 1);
    expect(world.ship.alive).toBe(false);
    expect(world.lives).toBe(cfg.startLives - 1);
    expect(sink.of("shipDestroyed")).toHaveLength(1);

    run(world, Math.ceil(cfg.ship.respawnDelay / DT) + 5);
    expect(world.ship.alive).toBe(false); // rock still sits on the spawn point

    rock.x = 10;
    rock.y = 10;
    const after = run(world, 1);
    expect(world.ship.alive).toBe(true);
    expect(world.ship.invulnerable).toBeCloseTo(cfg.ship.invulnerableTime);
    expect(after.of("shipRespawned")).toEqual([{ lives: cfg.startLives - 1 }]);
  });

  it("ignores collisions while invulnerable", () => {
    const { world } = emptyWorld();
    world.ship.invulnerable = 1;
    placeRock(world, 3, world.ship.x, world.ship.y);
    run(world, 10);
    expect(world.ship.alive).toBe(true);
  });

  it("ends the game when the last life is lost", () => {
    const { world } = emptyWorld({ startLives: 1 });
    world.lives = 1;
    placeRock(world, 2, world.ship.x, world.ship.y);
    const sink = run(world, 1);
    expect(world.phase).toBe("gameOver");
    expect(sink.of("gameOver")).toEqual([{ score: 0, wave: 1 }]);
    run(world, 60, { turn: 1, thrust: true, fire: true });
    expect(world.ship.alive).toBe(false);
  });

  it("starts a bigger wave after a delay once every rock is gone", () => {
    const { world, cfg } = emptyWorld();
    run(world, 1);
    expect(world.phase).toBe("waveClear");
    const sink = run(world, Math.ceil(cfg.waveDelay / DT) + 1);
    expect(world.phase).toBe("playing");
    expect(world.wave).toBe(2);
    expect(world.rocks).toHaveLength(cfg.baseRocks + 1);
    expect(sink.of("waveStarted")).toEqual([{ wave: 2, rocks: cfg.baseRocks + 1 }]);
  });

  it("awards an extra life at each score threshold", () => {
    const { world, cfg } = emptyWorld({ extraLifeEvery: 100 });
    placeRock(world, 1, world.ship.x, world.ship.y - 60);
    const sink = run(world, 20, { turn: 0, thrust: false, fire: true });
    expect(world.lives).toBe(cfg.startLives + 1);
    expect(sink.of("extraLife")).toEqual([{ lives: cfg.startLives + 1 }]);
    expect(world.nextExtraLife).toBe(200);
  });

  it("rejects non-positive dt", () => {
    const { world, rng, sink } = emptyWorld();
    expect(() => updateWorld(world, NO_CONTROLS, 0, rng, sink)).toThrow(RangeError);
  });
});

describe("procedural rock shapes", () => {
  it("are reproducible from a seed and stay near the unit circle", () => {
    const a = generateRockShapes({ seed: 9, variants: 4, vertices: 10 });
    const b = generateRockShapes({ seed: 9, variants: 4, vertices: 10 });
    expect(a).toEqual(b);
    for (const shape of a) {
      expect(shape).toHaveLength(10);
      for (const p of shape) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1.08 + 1e-9);
    }
    expect(() => generateRockShapes({ seed: 1, variants: 1, vertices: 2 })).toThrow(RangeError);
  });
});
