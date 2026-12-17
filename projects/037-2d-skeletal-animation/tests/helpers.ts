import { computeWorld, Skeleton, type BoneDef, type RigSource, type Rng } from "../src/core";
import { matrices, setTransform } from "../src/core/math";
import { applyToBind, createDelta, type Pose } from "../src/core/pose";

export function bone(name: string, parent: string | null, partial: Partial<BoneDef> = {}): BoneDef {
  return { name, parent, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, length: 10, ...partial };
}

/** Three bones of length 10 laid end to end along +x. */
export const armBones: BoneDef[] = [bone("upper", null), bone("fore", "upper", { x: 10 }), bone("hand", "fore", { x: 10 })];

export function placementAt(x = 0, y = 0, rotation = 0, scaleX = 1, scaleY = 1): Float64Array {
  const m = matrices(1);
  setTransform(m, 0, x, y, rotation, scaleX, scaleY);
  return m;
}

export function solve(skeleton: Skeleton, delta: Pose = createDelta(skeleton.size), placement = placementAt()) {
  const local = createDelta(skeleton.size);
  const world = matrices(skeleton.size);
  applyToBind(skeleton, delta, local);
  computeWorld(skeleton, local, placement, world);
  return { local, world, placement };
}

/** A rig with one bone; `clips` replaces the default one-second loop. */
export function oneBoneRig(clips: RigSource["clips"] = {}): RigSource {
  return { name: "test", bones: [{ name: "a", length: 10 }], clips };
}

export function randomBones(count: number, rng: Rng): BoneDef[] {
  return Array.from({ length: count }, (_, i) =>
    bone(`b${i}`, i === 0 ? null : `b${Math.floor(rng() * i)}`, {
      x: rng() * 20 - 10,
      y: rng() * 20 - 10,
      rotation: rng() * 6,
      scaleX: 0.8 + rng() * 0.4,
      scaleY: 0.8 + rng() * 0.4,
      length: 1 + rng() * 10,
    }),
  );
}
