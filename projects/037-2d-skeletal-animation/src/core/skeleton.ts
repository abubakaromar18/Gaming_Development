/** The immutable bone hierarchy shared by every instance of a rig. */
import { invert, matrices, multiply, setTransform } from "./math";
import { RigError } from "./rigError";

/** A bone's bind-pose transform, relative to its parent. Rotation in radians. */
export interface BoneDef {
  readonly name: string;
  readonly parent: string | null;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** Extent along local +x. Used for drawing, picking, and mesh building. */
  readonly length: number;
}

export class Skeleton {
  /** Sorted so every parent precedes its children. */
  readonly bones: readonly BoneDef[];
  /** Parent index per bone, or -1 for a root. `parents[i] < i` always holds. */
  readonly parents: Int32Array;
  readonly bindWorld: Float64Array;
  /** Takes a point from model space into each bone's bind-pose space. */
  readonly inverseBind: Float64Array;
  private readonly indices: ReadonlyMap<string, number>;

  constructor(defs: readonly BoneDef[]) {
    this.bones = sortParentsFirst(defs);
    this.indices = new Map(this.bones.map((bone, i) => [bone.name, i]));
    this.parents = Int32Array.from(this.bones, (b) => (b.parent === null ? -1 : this.indexOf(b.parent)));
    this.bindWorld = matrices(this.bones.length);
    this.inverseBind = matrices(this.bones.length);
    this.bones.forEach((bone, i) => {
      setTransform(this.bindWorld, i, bone.x, bone.y, bone.rotation, bone.scaleX, bone.scaleY);
      const parent = this.parents[i]!;
      if (parent >= 0) multiply(this.bindWorld, i, this.bindWorld, parent, this.bindWorld, i);
      if (!invert(this.inverseBind, i, this.bindWorld, i)) {
        throw new RigError(`bones.${bone.name}`, "bind pose has zero scale, so it cannot be inverted for skinning");
      }
    });
  }

  get size(): number {
    return this.bones.length;
  }

  has(name: string): boolean {
    return this.indices.has(name);
  }

  indexOf(name: string): number {
    const index = this.indices.get(name);
    if (index === undefined) throw new RigError("bones", `unknown bone "${name}"`);
    return index;
  }

  /**
   * Expands named weights into one weight per bone. A bone without its own
   * entry inherits its parent's, so `{ chest: 1 }` selects the whole upper
   * body and `{ chest: 1, head: 0 }` carves the head back out.
   */
  maskFrom(weights: Readonly<Record<string, number>>): Float64Array {
    for (const name of Object.keys(weights)) this.indexOf(name);
    const mask = new Float64Array(this.size);
    this.bones.forEach((bone, i) => {
      const parent = this.parents[i]!;
      mask[i] = weights[bone.name] ?? (parent >= 0 ? mask[parent]! : 0);
    });
    return mask;
  }
}

/**
 * Topological sort. Parents-first order is what lets forward kinematics be a
 * single forward loop instead of a recursive tree walk.
 */
function sortParentsFirst(defs: readonly BoneDef[]): BoneDef[] {
  if (defs.length === 0) throw new RigError("bones", "a rig needs at least one bone");
  const byName = new Map<string, BoneDef>();
  for (const def of defs) {
    if (byName.has(def.name)) throw new RigError(`bones.${def.name}`, "duplicate bone name");
    byName.set(def.name, def);
  }

  const sorted: BoneDef[] = [];
  const placed = new Set<string>();
  for (const def of defs) {
    // Walk up to the nearest placed ancestor, then unwind the chain downward.
    const chain: BoneDef[] = [];
    const visiting = new Set<string>();
    let current: BoneDef | undefined = def;
    while (current && !placed.has(current.name)) {
      if (visiting.has(current.name)) throw new RigError(`bones.${current.name}`, "bone is its own ancestor");
      visiting.add(current.name);
      chain.push(current);
      if (current.parent === null) break;
      const parent = byName.get(current.parent);
      if (!parent) throw new RigError(`bones.${current.name}`, `unknown parent "${current.parent}"`);
      current = parent;
    }
    for (const bone of chain.reverse()) {
      placed.add(bone.name);
      sorted.push(bone);
    }
  }
  return sorted;
}
