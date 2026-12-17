import { describe, expect, it } from "vitest";
import { boneOrigin, boneTip, Channel, computeSkinMatrices, mulberry32, pickBone, POSE_STRIDE, RigError, rotationToward, Skeleton } from "../src/core";
import { MAT, matrices, transformPoint, type Vec2 } from "../src/core/math";
import { createDelta } from "../src/core/pose";
import { armBones, bone, placementAt, randomBones, solve } from "./helpers";

const expectPoint = (actual: Vec2, x: number, y: number) => {
  expect(actual.x).toBeCloseTo(x, 9);
  expect(actual.y).toBeCloseTo(y, 9);
};

describe("skeleton", () => {
  it("sorts bones so parents come before children, whatever the authored order", () => {
    const skeleton = new Skeleton([...armBones].reverse());
    expect(skeleton.bones.map((b) => b.name)).toEqual(["upper", "fore", "hand"]);
    expect([...skeleton.parents]).toEqual([-1, 0, 1]);
  });

  it.each([
    ["a cycle", [bone("a", "b"), bone("b", "a")], /its own ancestor/],
    ["a missing parent", [bone("a", "ghost")], /unknown parent "ghost"/],
    ["duplicate names", [bone("a", null), bone("a", null)], /duplicate/],
    ["no bones", [], /at least one/],
    ["a zero-scale bind pose", [bone("a", null, { scaleX: 0 })], /zero scale/],
  ])("rejects %s", (_, bones, message) => {
    expect(() => new Skeleton(bones)).toThrow(RigError);
    expect(() => new Skeleton(bones)).toThrow(message);
  });

  it("expands masks down the hierarchy, letting a child override its parent", () => {
    const skeleton = new Skeleton(armBones);
    expect([...skeleton.maskFrom({ fore: 0.5 })]).toEqual([0, 0.5, 0.5]);
    expect([...skeleton.maskFrom({ upper: 1, hand: 0 })]).toEqual([1, 1, 0]);
    expect(() => skeleton.maskFrom({ tail: 1 })).toThrow(/unknown bone/);
  });
});

describe("forward kinematics", () => {
  it("carries a parent's rotation into every descendant", () => {
    const skeleton = new Skeleton(armBones);
    const delta = createDelta(3);
    delta[Channel.Rotation] = Math.PI / 2;
    const { world } = solve(skeleton, delta);
    expectPoint(boneOrigin(world, 1), 0, 10);
    expectPoint(boneTip(skeleton, world, 2), 0, 30);
  });

  it("accumulates rotations along the chain", () => {
    const skeleton = new Skeleton(armBones);
    const delta = createDelta(3);
    delta[POSE_STRIDE + Channel.Rotation] = Math.PI / 2;
    delta[2 * POSE_STRIDE + Channel.Rotation] = Math.PI / 2;
    expectPoint(boneTip(skeleton, solve(skeleton, delta).world, 2), 0, 10);
  });

  it("places and mirrors the whole character through the placement matrix", () => {
    const skeleton = new Skeleton(armBones);
    const { world } = solve(skeleton, createDelta(3), placementAt(100, 5, 0, -1));
    expectPoint(boneTip(skeleton, world, 2), 70, 5);
  });

  it("matches a recursive tree walk on random skeletons", () => {
    const rng = mulberry32(7);
    for (let trial = 0; trial < 30; trial++) {
      const skeleton = new Skeleton(randomBones(40, rng));
      const { local, world } = solve(skeleton);
      // Reference: push a point up through its ancestors one at a time.
      const toWorld = (i: number, p: Vec2): Vec2 => {
        const [x, y, r, sx, sy] = local.subarray(i * POSE_STRIDE, (i + 1) * POSE_STRIDE) as unknown as [number, number, number, number, number];
        const q = {
          x: x + Math.cos(r) * sx * p.x - Math.sin(r) * sy * p.y,
          y: y + Math.sin(r) * sx * p.x + Math.cos(r) * sy * p.y,
        };
        return skeleton.parents[i]! < 0 ? q : toWorld(skeleton.parents[i]!, q);
      };
      for (let i = 0; i < skeleton.size; i++) {
        const expected = toWorld(i, { x: 3, y: -2 });
        expectPoint(transformPoint(world, i, 3, -2), expected.x, expected.y);
      }
    }
  });

  it("yields identity skin matrices in the bind pose", () => {
    const skeleton = new Skeleton(randomBones(20, mulberry32(3)));
    const skin = matrices(skeleton.size);
    computeSkinMatrices(skeleton, solve(skeleton).world, skin);
    const identity = [1, 0, 0, 1, 0, 0];
    skin.forEach((v, i) => expect(v).toBeCloseTo(identity[i % MAT]!, 9));
  });
});

describe("pose editing", () => {
  it.each([1, -1])("aims a bone at a world point under a scaled, bent parent (facing %i)", (facing) => {
    const skeleton = new Skeleton(armBones);
    const delta = createDelta(3);
    delta[Channel.Rotation] = 0.7;
    delta[Channel.ScaleX] = 1.6;
    const placement = placementAt(50, 20, 0, facing);
    const { local, world } = solve(skeleton, delta, placement);
    const target = { x: 62, y: 55 };

    const rotation = rotationToward(skeleton, local, placement, world, 1, target)!;
    delta[POSE_STRIDE + Channel.Rotation] = rotation;
    const after = solve(skeleton, delta, placement).world;

    const origin = boneOrigin(after, 1);
    const tip = boneTip(skeleton, after, 1);
    const cross = (tip.x - origin.x) * (target.y - origin.y) - (tip.y - origin.y) * (target.x - origin.x);
    const dot = (tip.x - origin.x) * (target.x - origin.x) + (tip.y - origin.y) * (target.y - origin.y);
    expect(cross).toBeCloseTo(0, 6);
    expect(dot).toBeGreaterThan(0);
  });

  it("has no answer when the target is the joint or the parent is collapsed", () => {
    const skeleton = new Skeleton(armBones);
    const open = solve(skeleton);
    expect(rotationToward(skeleton, open.local, open.placement, open.world, 1, { x: 10, y: 0 })).toBeNull();
    const flat = placementAt(0, 0, 0, 0);
    const { local, world } = solve(skeleton, createDelta(3), flat);
    expect(rotationToward(skeleton, local, flat, world, 1, { x: 5, y: 5 })).toBeNull();
  });

  it("picks the nearest bone within reach", () => {
    const skeleton = new Skeleton(armBones);
    const { world } = solve(skeleton);
    expect(pickBone(skeleton, world, { x: 15, y: 2 }, 5)).toBe(1);
    expect(pickBone(skeleton, world, { x: 15, y: 9 }, 5)).toBeNull();
  });
});
