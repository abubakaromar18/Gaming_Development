/**
 * Where does a frame go? Run with `npm run bench`. Each task handles a crowd of
 * 200 characters, so a mean of 1 ms is 200 characters in 1 ms of a 16.7 ms frame.
 */
import { bench, describe } from "vitest";
import { Animator, BlendSpace1D, ClipMotion, computeWorld, getClip, getMask, loadRig, skinMesh, type Pose } from "../src/core";
import { POSE_STRIDE } from "../src/core/pose";
import { pipSource, RUN_SPEED, WALK_SPEED } from "../src/rigs/pip";

const CROWD = 200;
const rig = loadRig(pipSource);

const oneClip = Array.from({ length: CROWD }, (_, i) => {
  const animator = new Animator(rig.skeleton);
  animator.addLayer().play(new ClipMotion(getClip(rig, "walk"), { startAt: i / CROWD }), { fade: 0 });
  return animator;
});

const fullStack = Array.from({ length: CROWD }, (_, i) => {
  const animator = new Animator(rig.skeleton);
  const points = [{ at: WALK_SPEED, clip: getClip(rig, "walk") }, { at: RUN_SPEED, clip: getClip(rig, "run") }];
  animator.addLayer().play(new BlendSpace1D("gait", rig.skeleton.size, points, WALK_SPEED + i), { fade: 0 });
  animator.addLayer({ mask: getMask(rig, "waveArm") }).play(new ClipMotion(getClip(rig, "wave")), { fade: 0 });
  animator.addLayer({ mode: "additive" }).play(new ClipMotion(getClip(rig, "breathe")), { fade: 0 });
  return animator;
});

const meshes = rig.slots.flatMap((slot) => (slot.kind === "mesh" ? [{ mesh: slot.mesh, out: new Float64Array(slot.mesh.bind.length) }] : []));

const tick = (crowd: readonly Animator[]): void => {
  for (const animator of crowd) {
    animator.update(1 / 60);
    animator.evaluate();
  }
};

/** The textbook alternative: every bone re-walks its ancestors. Same answer, more work. */
function worldByRecursion(local: Pose, bone: number): [number, number, number, number, number, number] {
  const o = bone * POSE_STRIDE;
  const cos = Math.cos(local[o + 2]!);
  const sin = Math.sin(local[o + 2]!);
  const a = cos * local[o + 3]!, b = sin * local[o + 3]!, c = -sin * local[o + 4]!, d = cos * local[o + 4]!;
  const parent = rig.skeleton.parents[bone]!;
  if (parent < 0) return [a, b, c, d, local[o]!, local[o + 1]!];
  const [pa, pb, pc, pd, px, py] = worldByRecursion(local, parent);
  return [pa * a + pc * b, pb * a + pd * b, pa * c + pc * d, pb * c + pd * d, pa * local[o]! + pc * local[o + 1]! + px, pb * local[o]! + pd * local[o + 1]! + py];
}

describe(`whole pipeline, ${CROWD} characters`, () => {
  bench("one clip", () => tick(oneClip));
  bench("blend space + masked layer + additive layer", () => tick(fullStack));
  bench("skinning all meshes", () => {
    for (const animator of fullStack) for (const { mesh, out } of meshes) skinMesh(mesh, animator.skin, out);
  });
});

describe(`forward kinematics only, ${CROWD} characters`, () => {
  bench("sorted flat loop", () => {
    for (const a of oneClip) computeWorld(a.skeleton, a.local, a.placement, a.world);
  });
  bench("recursive per bone", () => {
    for (const a of oneClip) for (let i = 0; i < a.skeleton.size; i++) worldByRecursion(a.local, i);
  });
});
