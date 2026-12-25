import { describe, expect, it } from "vitest";
import { distance, easeOutCubic, SwordSwing, vec } from "../src/core";
import { STEP } from "./helpers";

const config = { innerRadius: 20, outerRadius: 100, arc: Math.PI, duration: 0.2 };

describe("SwordSwing", () => {
  it("eases the blade through the arc and stops at the end", () => {
    const sword = new SwordSwing(config, 0);
    expect(sword.start()).toBe(true);
    sword.update(0.1);
    expect(sword.angle).toBeCloseTo(Math.PI * easeOutCubic(0.5));
    expect(sword.angle).toBeGreaterThan(Math.PI / 2); // ease-out: past halfway at half time
    sword.update(0.15);
    expect(sword.angle).toBeCloseTo(Math.PI);
    expect(sword.swinging).toBe(false);
  });

  it("ignores a second start mid-swing and alternates direction between swings", () => {
    const sword = new SwordSwing(config, 0);
    sword.start();
    expect(sword.start()).toBe(false);
    for (let i = 0; i < 30; i++) sword.update(STEP);
    sword.start();
    for (let i = 0; i < 30; i++) sword.update(STEP);
    expect(sword.angle).toBeCloseTo(0);
  });

  it("places the swept edge along the blade", () => {
    const sword = new SwordSwing(config, Math.PI / 2);
    const pivot = vec(50, 50);
    const edge = sword.edge(pivot);
    expect(distance(edge.a, pivot)).toBeCloseTo(20);
    expect(edge.b.x).toBeCloseTo(50);
    expect(edge.b.y).toBeCloseTo(150);
  });

  it("validates its configuration", () => {
    expect(() => new SwordSwing({ ...config, innerRadius: 200 }, 0)).toThrow(RangeError);
    expect(() => new SwordSwing({ ...config, duration: 0 }, 0)).toThrow(RangeError);
  });
});
