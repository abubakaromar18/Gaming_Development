import { describe, expect, it } from "vitest";
import { DEFAULT_SCENE, meshSwoosh, meshTrail, mulberry32, PRESETS, Scene, SWOOSH_ALPHA, vec, type SceneInput } from "../src/core";
import { STEP } from "./helpers";

const idle: SceneInput = { pointer: null, fire: false, swing: false };

function run(scene: Scene, seconds: number, input: (tick: number) => SceneInput = () => idle): void {
  const ticks = Math.round(seconds / STEP);
  for (let i = 0; i < ticks; i++) scene.step(input(i), STEP);
}

describe("Scene", () => {
  it("is deterministic for a seed and diverges for another", () => {
    const script = (tick: number): SceneInput => ({ pointer: vec(700, 100), fire: tick % 40 === 0, swing: tick % 50 === 0 });
    const snapshot = (seed: number) => {
      const scene = new Scene(DEFAULT_SCENE, mulberry32(seed));
      run(scene, 2, script);
      return scene.projectiles.map((p) => [p.id, p.pos.x, p.pos.y, p.trail.length]);
    };
    expect(snapshot(7)).toEqual(snapshot(7));
    expect(snapshot(7)).not.toEqual(snapshot(8));
  });

  it("keeps a dead projectile's trail fading after it expires, then removes it", () => {
    const scene = new Scene({ ...DEFAULT_SCENE, projectile: { ...DEFAULT_SCENE.projectile, burst: 1, lifetime: 0.5 } }, mulberry32(1));
    scene.step({ ...idle, fire: true }, STEP);
    run(scene, 0.5);
    const p = scene.projectiles[0]!;
    expect(p.alive).toBe(false);
    expect(p.trail.isEmpty).toBe(false);
    run(scene, DEFAULT_SCENE.projectile.trail.lifetime + 0.05);
    expect(scene.projectiles).toHaveLength(0);
  });

  it("bounces projectiles off the floor and kills them after maxBounces", () => {
    const scene = new Scene({ ...DEFAULT_SCENE, projectile: { ...DEFAULT_SCENE.projectile, burst: 1, lifetime: 30 } }, mulberry32(2));
    scene.step({ pointer: vec(480, 539), fire: true, swing: false }, STEP); // straight down
    const p = scene.projectiles[0]!;
    let maxY = 0;
    run(scene, 10, () => {
      maxY = Math.max(maxY, p.pos.y);
      return idle;
    });
    expect(maxY).toBeLessThanOrEqual(DEFAULT_SCENE.height);
    expect(p.bounces).toBe(DEFAULT_SCENE.projectile.maxBounces + 1);
    expect(p.alive).toBe(false);
  });

  it("limits the number of active projectiles", () => {
    const scene = new Scene(DEFAULT_SCENE, mulberry32(3));
    run(scene, 0.5, () => ({ ...idle, fire: true }));
    expect(scene.projectiles.length).toBe(DEFAULT_SCENE.projectile.maxActive);
  });

  it("leaves a swoosh only while the sword swings, which then fades", () => {
    const scene = new Scene(DEFAULT_SCENE, mulberry32(4));
    run(scene, 0.1);
    expect(scene.swoosh.isEmpty).toBe(true);
    scene.step({ ...idle, swing: true }, STEP);
    run(scene, 0.1);
    expect(meshSwoosh(scene.swoosh, SWOOSH_ALPHA, 4, scene.time, true).vertexCount).toBeGreaterThan(8);
    run(scene, DEFAULT_SCENE.sword.duration + DEFAULT_SCENE.swordTrail.lifetime);
    expect(scene.swoosh.isEmpty).toBe(true);
  });

  it("meshes the cursor trail with every preset, with and without smoothing", () => {
    const scene = new Scene(DEFAULT_SCENE, mulberry32(5));
    run(scene, 0.3, (tick) => ({ ...idle, pointer: vec(100 + tick * 5, 200 + Math.sin(tick / 5) * 60) }));
    for (const preset of PRESETS) {
      const rough = meshTrail(scene.cursor, preset, scene.time, false);
      const smooth = meshTrail(scene.cursor, preset, scene.time, true);
      expect(rough.vertexCount).toBe(scene.cursor.length * 2);
      expect(smooth.vertexCount).toBeGreaterThan(rough.vertexCount);
      expect([...smooth.positions].every(Number.isFinite)).toBe(true);
    }
  });

  it("rejects invalid steps and configuration", () => {
    const scene = new Scene(DEFAULT_SCENE, mulberry32(6));
    expect(() => scene.step(idle, 0)).toThrow(RangeError);
    expect(() => new Scene({ ...DEFAULT_SCENE, restitution: 2 }, mulberry32(6))).toThrow(RangeError);
  });
});
