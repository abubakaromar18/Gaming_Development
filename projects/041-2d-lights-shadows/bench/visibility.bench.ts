import { bench, describe } from "vitest";
import {
  Rng,
  ShadowCaster,
  computeVisibility,
  computeVisibilityByRaycast,
  polygonEdges,
  type Light,
} from "../src/core";
import { parseLevel } from "../src/game/level";
import { StealthGame, NO_INPUT } from "../src/game/stealthGame";
import vault from "../src/levels/vault.json";
import { freePoint, randomScene } from "../tests/helpers";

// Sweep vs. brute-force ray casting, whole-world bounds, one light.
for (const shapes of [10, 50, 200]) {
  const rng = new Rng(shapes);
  const scene = randomScene(rng, shapes);
  const origins = Array.from({ length: 16 }, () => freePoint(rng, scene));
  let i = 0;
  describe(`one light, ${shapes} shapes (${scene.segments.length} segments)`, () => {
    bench("angular sweep", () => {
      computeVisibility(origins[i++ % origins.length]!, scene.segments, scene.bounds);
    });
    bench("ray casting reference", () => {
      computeVisibilityByRaycast(origins[i++ % origins.length]!, scene.segments, scene.bounds);
    }, shapes >= 200 ? { time: 0, iterations: 3, warmupTime: 0, warmupIterations: 0 } : { iterations: 50 });
  });
}

// Culling: 32 small lights in a 4000×4000 world of 600 shapes.
{
  const rng = new Rng(9);
  const scene = randomScene(rng, 600, { minX: 0, minY: 0, maxX: 4000, maxY: 4000 });
  const caster = new ShadowCaster(scene.bounds, 128);
  caster.setOccluders(scene.polygons.flatMap((p) => polygonEdges(p)));
  const lights: Light[] = Array.from({ length: 32 }, () => ({
    position: freePoint(rng, scene, 10),
    radius: 250,
    color: [1, 1, 1],
    intensity: 1,
    softRadius: 6,
    cone: null,
  }));
  describe(`32 lights, 600 shapes (${caster.segments.length} segments), 4000² world`, () => {
    bench("grid-culled, light-sized bounds", () => {
      for (const l of lights) caster.cast(l, 1);
    });
    bench("no culling, world bounds", () => {
      for (const l of lights) computeVisibility(l.position, caster.segments, scene.bounds);
    });
    bench("grid-culled, soft ×6", () => {
      for (const l of lights) caster.cast(l, 6);
    });
  });
}

// The real game: occluder rebuild + guard detection per simulation step.
{
  const game = new StealthGame(parseLevel(vault), 1);
  describe("stealth game", () => {
    bench("one simulation step", () => {
      game.step(NO_INPUT, 1 / 120);
    });
    bench("display lighting, soft ×16 (all lights)", () => {
      for (const l of game.lights()) game.caster.cast(l, 16);
    });
  });
}
