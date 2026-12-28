import { describe, expect, it } from "vitest";
import { distance, Explorer, hex, hexKey, mulberry32, World } from "../src/core";
import { worldFromArt } from "./helpers";

const STEP = 1 / 60;

const strip = () =>
  worldFromArt([
    ". . f . . .",
    " . . . . . .",
  ]);

describe("Explorer walking", () => {
  it("walks to the target over time and stops there", () => {
    const ex = new Explorer(strip(), { walkSpeed: 4, movePoints: 3, sightRadius: 3 });
    const start = ex.unit;
    const target = hex(5, 0);
    expect(ex.moveTo(target)).toBe(true);
    expect(ex.isWalking).toBe(true);
    for (let i = 0; i < 600 && ex.isWalking; i++) ex.update(STEP);
    expect(ex.unit).toEqual(target);
    expect(ex.isWalking).toBe(false);
    expect(distance(start, target)).toBeGreaterThan(0);
  });

  it("a large dt is spent across several steps", () => {
    const ex = new Explorer(strip(), { walkSpeed: 1, movePoints: 3, sightRadius: 3 });
    ex.moveTo(hex(0, 1));
    ex.update(10);
    expect(ex.unit).toEqual(hex(0, 1));
  });

  it("is frame-rate independent", () => {
    // 1.1 s of walking at two frame rates; the end point sits mid-step, away from any step boundary.
    const run = (frames: number) => {
      const ex = new Explorer(strip(), { walkSpeed: 3, movePoints: 3, sightRadius: 3 });
      ex.moveTo(hex(5, 1));
      for (let i = 0; i < frames; i++) ex.update(1.1 / frames);
      return ex.unitPose();
    };
    const a = run(33);
    const b = run(132);
    expect(a.t).toBeGreaterThan(0);
    expect(a.from).toEqual(b.from);
    expect(a.to).toEqual(b.to);
    expect(a.t).toBeCloseTo(b.t, 6);
  });

  it("interpolates mid-step and crosses costly terrain more slowly", () => {
    const ex = new Explorer(strip(), { walkSpeed: 2, movePoints: 3, sightRadius: 3 });
    ex.moveTo(hex(1, 0));
    ex.update(0.25);
    expect(ex.unitPose().t).toBeCloseTo(0.5, 9);
    ex.update(0.25);
    expect(ex.unit).toEqual(hex(1, 0));
    // The forest at (2, 0) costs 2, so the step takes twice as long.
    ex.moveTo(hex(2, 0));
    ex.update(0.5);
    expect(ex.unitPose().t).toBeCloseTo(0.5, 9);
  });

  it("refuses unreachable or no-op orders and rejects bad dt", () => {
    const ex = new Explorer(worldFromArt([". ~ ."]));
    expect(ex.moveTo(hex(2, 0))).toBe(false);
    expect(ex.moveTo(ex.unit)).toBe(false);
    expect(() => ex.update(-1)).toThrow(RangeError);
    expect(() => ex.update(NaN)).toThrow(RangeError);
  });

  it("a new order mid-walk keeps the step in progress", () => {
    const ex = new Explorer(strip(), { walkSpeed: 2, movePoints: 3, sightRadius: 3 });
    ex.moveTo(hex(5, 0));
    ex.update(0.25);
    const pose = ex.unitPose();
    ex.moveTo(hex(0, 1));
    expect(ex.unitPose()).toEqual(pose);
    for (let i = 0; i < 600 && ex.isWalking; i++) ex.update(STEP);
    expect(ex.unit).toEqual(hex(0, 1));
  });
});

describe("Explorer overlays", () => {
  const ex = new Explorer(World.generate(mulberry32(48)));
  const target = [...ex.world.tiles.hexes()].find((h) => distance(h, ex.unit) === 4 && ex.world.isPassable(h))!;

  it("shows nothing for hover-driven modes until something is hovered", () => {
    ex.hover(null);
    for (const mode of ["line", "ring", "range", "path"] as const) {
      ex.setMode(mode);
      expect(ex.overlay().hexes).toHaveLength(0);
    }
  });

  it("ignores hovering off the map", () => {
    ex.hover(hex(100, 100));
    expect(ex.hovered).toBeNull();
  });

  it("computes each query from the unit to the hovered hex", () => {
    ex.hover(target);
    ex.setMode("line");
    expect(ex.overlay().hexes).toHaveLength(5);
    ex.setMode("ring");
    for (const h of ex.overlay().hexes) expect(distance(h, ex.unit)).toBe(4);
    ex.setMode("range");
    for (const h of ex.overlay().hexes) expect(distance(h, ex.unit)).toBeLessThanOrEqual(4);
    ex.setMode("path");
    const path = ex.overlay();
    expect(path.hexes.at(-1)).toEqual(target);
    expect(path.labels.has(hexKey(target))).toBe(true);
  });

  it("reach labels every hex with its cost within the move budget", () => {
    ex.setMode("reach");
    const o = ex.overlay();
    expect(o.hexes.length).toBe(o.labels.size);
    for (const cost of o.labels.values()) expect(Number(cost)).toBeLessThanOrEqual(ex.config.movePoints);
  });

  it("field of view stays on the map and includes the unit", () => {
    ex.setMode("fov");
    const o = ex.overlay();
    expect(o.hexes.some((h) => hexKey(h) === hexKey(ex.unit))).toBe(true);
    for (const h of o.hexes) expect(ex.world.contains(h)).toBe(true);
  });
});
