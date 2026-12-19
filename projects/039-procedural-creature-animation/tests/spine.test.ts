import { describe, expect, it } from "vitest";
import { add, fromAngle, mulberry32, Spine, vec, wrapAngle } from "../src/core";
import { segmentLengths } from "./helpers";

const options = { spacing: 10, maxBend: 0.4 };

describe("Spine", () => {
  it("starts straight behind the head", () => {
    const spine = new Spine(5, vec(100, 50), 0, options);
    expect(spine.joints.map((j) => j.x)).toEqual([100, 90, 80, 70, 60]);
    expect(spine.joints.every((j) => j.y === 50)).toBe(true);
  });

  it("rejects chains shorter than two joints", () => {
    expect(() => new Spine(1, vec(0, 0), 0, options)).toThrow(RangeError);
  });

  it("keeps every segment exactly `spacing` long however the head moves", () => {
    const rng = mulberry32(1);
    const spine = new Spine(20, vec(0, 0), 0, options);
    let head = vec(0, 0);
    for (let i = 0; i < 2000; i++) {
      head = add(head, vec(rng() * 30 - 15, rng() * 30 - 15));
      spine.follow(head, rng() * 7);
      for (const len of segmentLengths(spine.joints)) expect(len).toBeCloseTo(10, 9);
    }
  });

  it("never bends a segment more than maxBend from the one ahead", () => {
    const rng = mulberry32(2);
    const spine = new Spine(20, vec(0, 0), 0, options);
    let head = vec(0, 0);
    for (let i = 0; i < 2000; i++) {
      const heading = rng() * 7;
      head = add(head, fromAngle(heading, 8));
      spine.follow(head, heading);
      expect(Math.abs(wrapAngle(spine.segmentAngle(0) - heading))).toBeLessThanOrEqual(0.4 + 1e-9);
      for (let s = 1; s < spine.size - 1; s++) {
        expect(Math.abs(wrapAngle(spine.segmentAngle(s) - spine.segmentAngle(s - 1)))).toBeLessThanOrEqual(0.4 + 1e-9);
      }
    }
  });

  it("drags the body after the head like a rope", () => {
    const spine = new Spine(4, vec(0, 0), 0, options);
    spine.follow(vec(5, 0), 0);
    expect(spine.joints.map((j) => j.x)).toEqual([5, -5, -15, -25]);
  });

  it("curls into an arc when the head circles", () => {
    const spine = new Spine(10, vec(0, 0), 0, options);
    for (let i = 0; i < 400; i++) {
      const a = i * 0.05;
      spine.follow(vec(Math.cos(a) * 60, Math.sin(a) * 60), a + Math.PI / 2);
    }
    // Every joint ends up close to the circle the head traced.
    for (const joint of spine.joints) expect(Math.hypot(joint.x, joint.y)).toBeGreaterThan(40);
  });

  it("survives the head not moving at all", () => {
    const spine = new Spine(6, vec(0, 0), 1, options);
    for (let i = 0; i < 10; i++) spine.follow(vec(0, 0), 1);
    expect(spine.joints.every((j) => Number.isFinite(j.x) && Number.isFinite(j.y))).toBe(true);
    expect(segmentLengths(spine.joints).every((len) => Math.abs(len - 10) < 1e-9)).toBe(true);
  });
});
