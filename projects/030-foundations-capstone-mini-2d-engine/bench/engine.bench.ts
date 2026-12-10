/**
 * Micro-benchmarks for the hot paths. Run with `npm run bench`.
 * Numbers are for comparing changes on one machine, not absolute targets.
 */
import { bench, describe } from "vitest";
import { DrawList, EventBus, InputMapper, mulberry32, Pool } from "../src/engine";
import { DEFAULT_CONFIG } from "../src/game/config";
import type { GameEvents } from "../src/game/types";
import { createWorld, makeRock, updateWorld } from "../src/game/world";

describe("world update", () => {
  for (const rocks of [10, 200, 2000]) {
    const rng = mulberry32(1);
    const bus = new EventBus<GameEvents>();
    const world = createWorld(DEFAULT_CONFIG, rng, bus);
    world.ship.invulnerable = Number.POSITIVE_INFINITY;
    world.rocks = [];
    for (let i = 0; i < rocks; i++) world.rocks.push(makeRock(world, 3, rng() * 960, rng() * 640, rng));
    bench(`${rocks} rocks, ship firing`, () => {
      updateWorld(world, { turn: 1, thrust: true, fire: true }, 1 / 60, rng, bus);
      bus.flush();
    });
  }
});

describe("engine subsystems", () => {
  type E = { hit: number };
  const bus = new EventBus<E>();
  for (let i = 0; i < 8; i++) bus.on("hit", () => {});
  bench("event bus: enqueue + flush 100 events to 8 listeners", () => {
    for (let i = 0; i < 100; i++) bus.enqueue("hit", i);
    bus.flush();
  });

  const pool = new Pool(1024, () => ({ x: 0 }));
  bench("pool: acquire and release 1024 items", () => {
    for (let i = 0; i < 1024; i++) pool.acquire();
    pool.releaseAll();
  });

  const input = new InputMapper({ left: ["ArrowLeft", "KeyA"], right: ["ArrowRight"], fire: ["Space"] });
  bench("input: key events + sample", () => {
    input.keyDown("ArrowLeft");
    input.keyDown("Space");
    input.sample();
    input.keyUp("ArrowLeft");
    input.keyUp("Space");
    input.sample();
  });

  const draw = new DrawList();
  bench("draw list: 1000 commands across 4 layers, sorted", () => {
    draw.reset();
    for (let i = 0; i < 1000; i++) draw.layer(i % 4).circle(i, i, 2, { color: "#fff" });
    draw.commands();
  });
});
