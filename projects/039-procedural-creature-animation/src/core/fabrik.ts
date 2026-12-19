import { add, cross, distance, normalize, reflectAcrossLine, scale, sub, vec, type Vec2 } from "./vec";

export interface FabrikOptions {
  /** Stop once the end effector is this close to the target. */
  readonly tolerance: number;
  readonly maxIterations: number;
  /**
   * Which way interior joints should bend, as the sign of
   * cross(target - root, joint - root). Omit to accept whichever side the
   * solver converges to.
   */
  readonly bendSign?: 1 | -1;
}

export interface FabrikResult {
  readonly reached: boolean;
  readonly iterations: number;
  /** Distance left between the end effector and the target. */
  readonly error: number;
}

export const chainLength = (lengths: readonly number[]): number => lengths.reduce((sum, len) => sum + len, 0);

/** The point `len` away from `anchor`, in the direction of `toward`. */
function placeFrom(anchor: Vec2, toward: Vec2, len: number): Vec2 {
  return add(anchor, scale(normalize(sub(toward, anchor), vec(1, 0)), len));
}

/** Signed amount the interior joints bend away from the root-to-end line. */
function bendAmount(joints: readonly Vec2[]): number {
  const root = joints[0]!;
  const axis = sub(joints[joints.length - 1]!, root);
  let total = 0;
  for (let i = 1; i < joints.length - 1; i++) total += cross(axis, sub(joints[i]!, root));
  return total;
}

/**
 * FABRIK (Forward And Backward Reaching Inverse Kinematics), solved in place.
 *
 * `joints[0]` is the fixed root and `lengths[i]` the length of the segment
 * from joint i to joint i+1. Each iteration drags the chain end-first onto the
 * target (backward pass), then root-first back onto the root (forward pass).
 * Each pass only ever re-places a joint along the line to its neighbour, so
 * segment lengths are exact after every pass and there are no angles, matrices,
 * or Jacobians involved. That makes it cheap enough to run for dozens of legs
 * per creature every tick.
 *
 * Warm starting matters: the caller keeps the joints between ticks, so the
 * solver usually converges in one or two iterations from last tick's pose.
 */
export function solveFabrik(joints: Vec2[], lengths: readonly number[], target: Vec2, options: FabrikOptions): FabrikResult {
  if (joints.length !== lengths.length + 1) {
    throw new RangeError(`a chain of ${lengths.length} segments needs ${lengths.length + 1} joints, got ${joints.length}`);
  }
  const n = joints.length;
  const root = joints[0]!;
  const total = chainLength(lengths);

  // Out of reach: the best possible pose is a straight line toward the target.
  if (distance(root, target) >= total) {
    const dir = normalize(sub(target, root), vec(1, 0));
    for (let i = 0; i < lengths.length; i++) joints[i + 1] = add(joints[i]!, scale(dir, lengths[i]!));
    return { reached: false, iterations: 0, error: distance(joints[n - 1]!, target) };
  }

  if (options.bendSign !== undefined) prebend(joints, lengths, options.bendSign);

  let iterations = 0;
  let error = distance(joints[n - 1]!, target);
  while (error > options.tolerance && iterations < options.maxIterations) {
    joints[n - 1] = target;
    for (let i = n - 2; i >= 0; i--) joints[i] = placeFrom(joints[i + 1]!, joints[i]!, lengths[i]!);
    joints[0] = root;
    for (let i = 0; i < n - 1; i++) joints[i + 1] = placeFrom(joints[i]!, joints[i + 1]!, lengths[i]!);
    iterations++;
    error = distance(joints[n - 1]!, target);
  }

  if (options.bendSign !== undefined) orientBend(joints, options.bendSign);
  return { reached: error <= options.tolerance, iterations, error };
}

/**
 * A perfectly straight chain only ever folds along its own line, so give it a
 * small kink toward the requested side before solving.
 */
function prebend(joints: Vec2[], lengths: readonly number[], bendSign: 1 | -1): void {
  const root = joints[0]!;
  const end = joints[joints.length - 1]!;
  const span = distance(root, end);
  if (Math.abs(bendAmount(joints)) > 1e-6 * Math.max(1, span * span)) return;
  const axis = normalize(sub(end, root), vec(1, 0));
  // In y-down coordinates, (-y, x) is the side with a positive cross product.
  const side = scale(vec(-axis.y, axis.x), bendSign * 0.05 * chainLength(lengths));
  for (let i = 1; i < joints.length - 1; i++) joints[i] = add(joints[i]!, side);
}

/**
 * Knees and elbows must bend the anatomically right way. Mirroring every
 * interior joint across the root-to-end line is an isometry that leaves both
 * ends fixed, so it flips the bend without disturbing the solution.
 */
function orientBend(joints: Vec2[], bendSign: 1 | -1): void {
  if (joints.length < 3 || Math.sign(bendAmount(joints)) !== -bendSign) return;
  const root = joints[0]!;
  const end = joints[joints.length - 1]!;
  for (let i = 1; i < joints.length - 1; i++) joints[i] = reflectAcrossLine(joints[i]!, root, end);
}
