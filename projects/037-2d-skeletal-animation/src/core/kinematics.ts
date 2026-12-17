/** Forward kinematics, and the one inverse question a pose editor asks. */
import { invert, matrices, MAT, multiply, setTransform, transformPoint, type Vec2 } from "./math";
import { Channel, POSE_STRIDE, type Pose } from "./pose";
import type { Skeleton } from "./skeleton";

/**
 * Turns parent-relative transforms into world matrices:
 *
 *   world[i] = world[parent(i)] * local[i]      (roots use `placement`)
 *
 * Bones are sorted parents-first, so by the time the loop reaches a child its
 * parent is final. `placement` puts the whole character in the scene and
 * carries its facing: a negative x scale mirrors everything below it.
 */
export function computeWorld(skeleton: Skeleton, local: Pose, placement: Float64Array, world: Float64Array): void {
  const { parents } = skeleton;
  for (let i = 0, o = 0; i < parents.length; i++, o += POSE_STRIDE) {
    setTransform(world, i, local[o]!, local[o + 1]!, local[o + 2]!, local[o + 3]!, local[o + 4]!);
    const parent = parents[i]!;
    if (parent < 0) multiply(world, i, placement, 0, world, i);
    else multiply(world, i, world, parent, world, i);
  }
}

/**
 * skin[i] = world[i] * inverseBind[i]: carries a vertex authored in model space
 * to where bone i would take it. It is the identity in the bind pose.
 */
export function computeSkinMatrices(skeleton: Skeleton, world: Float64Array, skin: Float64Array): void {
  for (let i = 0; i < skeleton.size; i++) multiply(skin, i, world, i, skeleton.inverseBind, i);
}

export function boneOrigin(world: Float64Array, bone: number): Vec2 {
  const o = bone * MAT;
  return { x: world[o + 4]!, y: world[o + 5]! };
}

export function boneTip(skeleton: Skeleton, world: Float64Array, bone: number): Vec2 {
  return transformPoint(world, bone, skeleton.bones[bone]!.length, 0);
}

const scratch = matrices(1);

/**
 * The local rotation that points `bone` at a world position. Working in parent
 * space keeps it correct under mirrored or non-uniformly scaled ancestors.
 * Returns null when there is no answer: a collapsed parent, or a target on the joint.
 */
export function rotationToward(
  skeleton: Skeleton,
  local: Pose,
  placement: Float64Array,
  world: Float64Array,
  bone: number,
  target: Vec2,
): number | null {
  const parent = skeleton.parents[bone]!;
  const solvable = parent < 0 ? invert(scratch, 0, placement, 0) : invert(scratch, 0, world, parent);
  if (!solvable) return null;
  const inParent = transformPoint(scratch, 0, target.x, target.y);
  const o = bone * POSE_STRIDE;
  const dx = inParent.x - local[o + Channel.X]!;
  const dy = inParent.y - local[o + Channel.Y]!;
  return dx === 0 && dy === 0 ? null : Math.atan2(dy, dx);
}

/** The bone whose segment passes closest to a point, or null beyond `maxDistance`. */
export function pickBone(skeleton: Skeleton, world: Float64Array, point: Vec2, maxDistance: number): number | null {
  let best: number | null = null;
  let bestDistance = maxDistance;
  for (let i = 0; i < skeleton.size; i++) {
    if (skeleton.bones[i]!.length === 0) continue;
    const distance = distanceToSegment(point, boneOrigin(world, i), boneTip(skeleton, world, i));
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

function distanceToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}
