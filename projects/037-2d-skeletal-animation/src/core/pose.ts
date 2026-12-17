/**
 * Poses are flat arrays with five channels per bone. Two flavours share the
 * layout:
 *
 *  - A **delta** pose holds offsets from the bind pose. Clips sample to deltas
 *    and all blending happens on deltas. The identity delta is "no change".
 *  - A **local** pose holds absolute parent-relative transforms, ready for FK.
 *
 * Keeping clips as deltas means an additive layer needs no separate reference
 * pose, and bones a clip never mentions rest at bind automatically.
 */
import { lerp, wrapAngle } from "./math";
import type { Skeleton } from "./skeleton";

export type Pose = Float64Array;

/** Channel offsets within one bone's slice of a pose. */
export const Channel = { X: 0, Y: 1, Rotation: 2, ScaleX: 3, ScaleY: 4 } as const;
export type Channel = (typeof Channel)[keyof typeof Channel];

/** Floats per bone. */
export const POSE_STRIDE = 5;

export function createDelta(boneCount: number): Pose {
  return resetDelta(new Float64Array(boneCount * POSE_STRIDE));
}

export function resetDelta(pose: Pose): Pose {
  pose.fill(0);
  for (let o = 0; o < pose.length; o += POSE_STRIDE) {
    pose[o + Channel.ScaleX] = 1;
    pose[o + Channel.ScaleY] = 1;
  }
  return pose;
}

/**
 * Moves `into` toward `target` by `weight`, optionally scaled per bone by a mask.
 *
 * Rotations take the short way round, so a pose that ended a full somersault
 * at -360 degrees fades to 0 without unwinding the flip. But both poses keep
 * moving during a fade, and when they pass through opposite directions the
 * short way switches sides: at half weight that is a 180 degree pop. Passing
 * `gaps` (one number per bone, initially zero, kept for the whole fade) makes
 * the blend stick with the direction it set out in.
 */
export function blendDelta(into: Pose, target: Pose, weight: number, mask?: Float64Array, gaps?: Float64Array): void {
  for (let bone = 0, o = 0; o < into.length; bone++, o += POSE_STRIDE) {
    const w = mask ? weight * mask[bone]! : weight;
    let gap = wrapAngle(target[o + 2]! - into[o + 2]!);
    if (gaps) {
      // At weight 0 or 1 both ways round look the same, so it is safe to choose afresh.
      if (w > 0 && w < 1) gap = gaps[bone]! + wrapAngle(gap - gaps[bone]!);
      gaps[bone] = gap;
    }
    if (w === 0) continue;
    into[o] = lerp(into[o]!, target[o]!, w);
    into[o + 1] = lerp(into[o + 1]!, target[o + 1]!, w);
    into[o + 2]! += gap * w;
    into[o + 3] = lerp(into[o + 3]!, target[o + 3]!, w);
    into[o + 4] = lerp(into[o + 4]!, target[o + 4]!, w);
  }
}

/** Stacks `extra` on top of `into`: offsets add, scales multiply. */
export function addDelta(into: Pose, extra: Pose, weight: number, mask?: Float64Array): void {
  for (let bone = 0, o = 0; o < into.length; bone++, o += POSE_STRIDE) {
    const w = mask ? weight * mask[bone]! : weight;
    if (w === 0) continue;
    into[o]! += extra[o]! * w;
    into[o + 1]! += extra[o + 1]! * w;
    into[o + 2]! += extra[o + 2]! * w;
    into[o + 3]! *= lerp(1, extra[o + 3]!, w);
    into[o + 4]! *= lerp(1, extra[o + 4]!, w);
  }
}

/** local = bind + delta, the last step before forward kinematics. */
export function applyToBind(skeleton: Skeleton, delta: Pose, local: Pose): void {
  for (let i = 0, o = 0; i < skeleton.size; i++, o += POSE_STRIDE) {
    const bone = skeleton.bones[i]!;
    local[o] = bone.x + delta[o]!;
    local[o + 1] = bone.y + delta[o + 1]!;
    local[o + 2] = bone.rotation + delta[o + 2]!;
    local[o + 3] = bone.scaleX * delta[o + 3]!;
    local[o + 4] = bone.scaleY * delta[o + 4]!;
  }
}
