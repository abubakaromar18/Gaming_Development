import { describe, expect, it } from "vitest";
import { buildLimb, Channel, computeSkinMatrices, POSE_STRIDE, Skeleton, skinMesh, type SkinnedMesh } from "../src/core";
import { matrices } from "../src/core/math";
import { createDelta, type Pose } from "../src/core/pose";
import { armBones, placementAt, solve } from "./helpers";

const skeleton = new Skeleton(armBones);
const limb = buildLimb(skeleton, { chain: ["upper", "fore"], radii: [2, 2, 2], rings: 10 });

function deform(mesh: SkinnedMesh, delta: Pose = createDelta(3), placement = placementAt()): Float64Array {
  const skin = matrices(3);
  computeSkinMatrices(skeleton, solve(skeleton, delta, placement).world, skin);
  const out = new Float64Array(mesh.bind.length);
  skinMesh(mesh, skin, out);
  return out;
}

const bentElbow = (radians: number): Pose => {
  const delta = createDelta(3);
  delta[POSE_STRIDE + Channel.Rotation] = radians;
  return delta;
};

const signedArea = (points: Float64Array, loop: ArrayLike<number>): number => {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]! * 2;
    const b = loop[(i + 1) % loop.length]! * 2;
    sum += points[a]! * points[b + 1]! - points[b]! * points[a + 1]!;
  }
  return sum / 2;
};

describe("limb mesh", () => {
  it("has weights that sum to one on every vertex", () => {
    for (let v = 0; v < limb.weights.length; v += 2) expect(limb.weights[v]! + limb.weights[v + 1]!).toBeCloseTo(1, 12);
  });

  it("is tiled by its triangles: consistent winding, areas adding up to the outline", () => {
    let total = 0;
    for (let t = 0; t < limb.triangles.length; t += 3) {
      const area = signedArea(limb.bind, limb.triangles.subarray(t, t + 3));
      expect(area).toBeGreaterThan(0);
      total += area;
    }
    expect(total).toBeCloseTo(Math.abs(signedArea(limb.bind, limb.outline)), 9);
    expect(new Set(limb.outline).size).toBe(limb.bind.length / 2);
  });

  it("rejects chains that do not connect and mismatched radii", () => {
    expect(() => buildLimb(skeleton, { chain: ["upper", "hand"], radii: [1, 1, 1], rings: 4 })).toThrow(/not a child/);
    expect(() => buildLimb(skeleton, { chain: ["upper"], radii: [1], rings: 4 })).toThrow(/expected 2 radii/);
  });
});

describe("linear blend skinning", () => {
  it("leaves vertices alone in the bind pose", () => {
    deform(limb).forEach((v, i) => expect(v).toBeCloseTo(limb.bind[i]!, 9));
  });

  it("moves rigidly when the whole character moves", () => {
    const moved = deform(limb, createDelta(3), placementAt(40, -7));
    moved.forEach((v, i) => expect(v).toBeCloseTo(limb.bind[i]! + (i % 2 === 0 ? 40 : -7), 9));
  });

  it("keeps the surface continuous around a bent elbow", () => {
    const edges = (points: Float64Array) =>
      Array.from(limb.outline, (a, i) => {
        const b = limb.outline[(i + 1) % limb.outline.length]!;
        return Math.hypot(points[a * 2]! - points[b * 2]!, points[a * 2 + 1]! - points[b * 2 + 1]!);
      });
    const longest = Math.max(...edges(deform(limb, bentElbow(Math.PI / 2))));
    expect(longest).toBeLessThan(2 * Math.max(...edges(limb.bind)));
  });

  it("thins at sharp bends, the known cost of averaging matrices", () => {
    const area = (radians: number) => Math.abs(signedArea(deform(limb, bentElbow(radians)), limb.outline));
    expect(area(Math.PI / 4) / area(0)).toBeGreaterThan(0.95);
    expect(area(2.6)).toBeLessThan(area(Math.PI / 4));
  });
});
