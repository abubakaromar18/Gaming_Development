/** A fully loaded rig: everything instances share, all references resolved. */
import type { Clip } from "./clip";
import type { SkinnedMesh } from "./mesh";
import { RigError } from "./rigError";
import type { Skeleton } from "./skeleton";

/** Vector art in a bone's local space. Angles in radians. */
export type Shape =
  | { readonly kind: "ellipse"; readonly x: number; readonly y: number; readonly rx: number; readonly ry: number }
  | { readonly kind: "polygon"; readonly points: readonly (readonly [number, number])[] };

/** A drawable part, listed back to front. `color` is a key into the active skin. */
export type Slot =
  | { readonly kind: "shape"; readonly name: string; readonly color: string; readonly bone: number; readonly shape: Shape }
  | { readonly kind: "mesh"; readonly name: string; readonly color: string; readonly mesh: SkinnedMesh };

/** Colour key to CSS colour. Swapping skins recolours a character for free. */
export type Skin = ReadonlyMap<string, string>;

export interface Rig {
  readonly name: string;
  readonly skeleton: Skeleton;
  readonly clips: ReadonlyMap<string, Clip>;
  readonly masks: ReadonlyMap<string, Float64Array>;
  readonly slots: readonly Slot[];
  readonly skins: ReadonlyMap<string, Skin>;
}

export function getClip(rig: Rig, name: string): Clip {
  const clip = rig.clips.get(name);
  if (!clip) throw new RigError("clips", `rig "${rig.name}" has no clip "${name}"`);
  return clip;
}

export function getMask(rig: Rig, name: string): Float64Array {
  const mask = rig.masks.get(name);
  if (!mask) throw new RigError("masks", `rig "${rig.name}" has no mask "${name}"`);
  return mask;
}
