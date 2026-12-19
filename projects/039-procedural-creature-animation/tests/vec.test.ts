import { describe, expect, it } from "vitest";
import { approach, reflectAcrossLine, vec, wrapAngle } from "../src/core";

describe("vector helpers", () => {
  it("wraps angles into [-π, π)", () => {
    expect(wrapAngle(Math.PI)).toBeCloseTo(-Math.PI);
    expect(wrapAngle(3 * Math.PI + 0.5)).toBeCloseTo(-Math.PI + 0.5);
    expect(wrapAngle(-0.25)).toBeCloseTo(-0.25);
  });

  it("reflects a point across a line", () => {
    const p = reflectAcrossLine(vec(1, 2), vec(0, 0), vec(5, 0));
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(-2);
  });

  it("approaches a value without overshooting", () => {
    expect(approach(0, 10, 3)).toBe(3);
    expect(approach(9, 10, 3)).toBe(10);
    expect(approach(5, -5, 2)).toBe(3);
  });
});
