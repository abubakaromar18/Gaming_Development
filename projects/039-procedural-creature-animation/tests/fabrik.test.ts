import { describe, expect, it } from "vitest";
import { cross, distance, mulberry32, solveFabrik, sub, vec, type Vec2 } from "../src/core";
import { segmentLengths } from "./helpers";

const opts = { tolerance: 0.01, maxIterations: 30 };

function straightChain(lengths: number[]): Vec2[] {
  const joints = [vec(0, 0)];
  for (const len of lengths) joints.push(vec(joints[joints.length - 1]!.x + len, 0));
  return joints;
}

describe("FABRIK", () => {
  it("reaches a target inside its range and keeps segment lengths", () => {
    const lengths = [10, 8, 6];
    const joints = straightChain(lengths);
    const result = solveFabrik(joints, lengths, vec(5, 12), opts);
    expect(result.reached).toBe(true);
    expect(distance(joints[3]!, vec(5, 12))).toBeLessThanOrEqual(0.01);
    segmentLengths(joints).forEach((len, i) => expect(len).toBeCloseTo(lengths[i]!, 6));
    expect(joints[0]).toEqual(vec(0, 0));
  });

  it("points straight at a target out of reach", () => {
    const lengths = [10, 10];
    const joints = straightChain(lengths);
    const result = solveFabrik(joints, lengths, vec(0, 100), opts);
    expect(result.reached).toBe(false);
    expect(result.error).toBeCloseTo(80);
    expect(joints[2]!.x).toBeCloseTo(0);
    expect(joints[2]!.y).toBeCloseTo(20);
  });

  it("bends a straight chain toward the requested side", () => {
    for (const bendSign of [1, -1] as const) {
      const lengths = [10, 10];
      const joints = straightChain(lengths);
      solveFabrik(joints, lengths, vec(12, 0), { ...opts, bendSign });
      expect(Math.sign(cross(sub(joints[2]!, joints[0]!), sub(joints[1]!, joints[0]!)))).toBe(bendSign);
      expect(distance(joints[2]!, vec(12, 0))).toBeLessThan(0.01);
    }
  });

  it("flips a knee that converged to the wrong side", () => {
    const lengths = [10, 10];
    const joints = [vec(0, 0), vec(6, -8), vec(12, 0)];
    solveFabrik(joints, lengths, vec(12, 0), { ...opts, bendSign: 1 });
    expect(joints[1]!.y).toBeCloseTo(8);
    segmentLengths(joints).forEach((len) => expect(len).toBeCloseTo(10, 6));
  });

  it("converges in a few iterations when warm started", () => {
    const lengths = [12, 12];
    const joints = straightChain(lengths);
    solveFabrik(joints, lengths, vec(10, 10), opts);
    const result = solveFabrik(joints, lengths, vec(10.5, 10), opts);
    expect(result.iterations).toBeLessThanOrEqual(3);
  });

  it("holds up on random chains and targets", () => {
    const rng = mulberry32(9);
    for (let trial = 0; trial < 300; trial++) {
      const lengths = Array.from({ length: 2 + Math.floor(rng() * 4) }, () => 1 + rng() * 10);
      const joints = straightChain(lengths);
      const target = vec(rng() * 60 - 30, rng() * 60 - 30);
      solveFabrik(joints, lengths, target, { ...opts, bendSign: rng() < 0.5 ? 1 : -1 });
      segmentLengths(joints).forEach((len, i) => expect(len).toBeCloseTo(lengths[i]!, 6));
      expect(joints[0]).toEqual(vec(0, 0));
    }
  });

  it("rejects mismatched joint and segment counts", () => {
    expect(() => solveFabrik([vec(0, 0)], [5], vec(1, 1), opts)).toThrow(RangeError);
  });
});
