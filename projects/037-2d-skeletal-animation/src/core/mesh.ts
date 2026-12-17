/**
 * Skinned meshes. Rigid parts hinge like paper dolls and open gaps at joints.
 * A skinned mesh lets vertices near a joint follow two bones at once, so an
 * elbow bends as one continuous surface.
 */
import { lerp, MAT, smoothstep, transformPoint, type Vec2 } from "./math";
import { RigError } from "./rigError";
import type { Skeleton } from "./skeleton";

/** Bones that may pull on one vertex. A chain needs only its two nearest. */
export const INFLUENCES = 2;

export interface SkinnedMesh {
  /** Bind-pose vertices in model space, as x, y pairs. */
  readonly bind: Float64Array;
  /** INFLUENCES bone indices per vertex. */
  readonly bones: Uint16Array;
  /** INFLUENCES weights per vertex, summing to 1. */
  readonly weights: Float64Array;
  /** Vertex indices in threes. */
  readonly triangles: Uint16Array;
  /** Vertex indices around the silhouette, for filling as a single path. */
  readonly outline: Uint16Array;
}

export interface LimbOptions {
  /** Connected bones, root to tip. */
  readonly chain: readonly string[];
  /** Half-width at each joint plus one for the tip: chain.length + 1 values. */
  readonly radii: readonly number[];
  /** Cross-sections per bone. */
  readonly rings: number;
}

/** Fraction of a bone, measured from its joint, over which weights blend. */
const JOINT_BLEND = 0.4;
const CAP_SEGMENTS = 5;

/** Builds a rounded tube along a bone chain with weights that blend across joints. */
export function buildLimb(skeleton: Skeleton, { chain, radii, rings }: LimbOptions): SkinnedMesh {
  const path = `mesh(${chain.join(" > ")})`;
  const bones = chain.map((name) => skeleton.indexOf(name));
  if (bones.length === 0) throw new RigError(path, "chain is empty");
  if (radii.length !== bones.length + 1) throw new RigError(path, `expected ${bones.length + 1} radii, got ${radii.length}`);
  bones.forEach((bone, i) => {
    if (i > 0 && skeleton.parents[bone] !== bones[i - 1]) throw new RigError(path, `"${chain[i]}" is not a child of "${chain[i - 1]}"`);
    if (skeleton.bones[bone]!.length <= 0) throw new RigError(path, `"${chain[i]}" has no length`);
  });

  const builder = new MeshBuilder();
  const left: number[] = [];
  const right: number[] = [];
  bones.forEach((bone, i) => {
    const length = skeleton.bones[bone]!.length;
    const isLast = i === bones.length - 1;
    for (let ring = 0; ring < rings + (isLast ? 1 : 0); ring++) {
      const t = ring / rings;
      const radius = lerp(radii[i]!, radii[i + 1]!, t);
      const influence = weightsAt(bones, i, t);
      for (const [side, list] of [[1, left], [-1, right]] as const) {
        // Offsetting in the bone's own frame keeps the tube square to the bone.
        list.push(builder.add(transformPoint(skeleton.bindWorld, bone, t * length, side * radius), influence));
      }
    }
  });

  for (let i = 0; i + 1 < left.length; i++) {
    builder.triangle(left[i]!, right[i]!, right[i + 1]!);
    builder.triangle(left[i]!, right[i + 1]!, left[i + 1]!);
  }
  const first = bones[0]!;
  const last = bones.at(-1)!;
  const tipLength = skeleton.bones[last]!.length;
  const endCap = addCap(builder, skeleton, last, tipLength, radii.at(-1)!, Math.PI / 2, left.at(-1)!, right.at(-1)!);
  const startCap = addCap(builder, skeleton, first, 0, radii[0]!, -Math.PI / 2, right[0]!, left[0]!);
  return builder.build([...left, ...endCap, ...right.toReversed(), ...startCap]);
}

interface Influence {
  readonly bones: readonly [number, number];
  readonly weights: readonly [number, number];
}

/** Weights at fraction `t` along chain bone `i`. Both bones pull equally on a joint. */
function weightsAt(chain: readonly number[], i: number, t: number): Influence {
  const own = chain[i]!;
  const previous = chain[i - 1];
  const next = chain[i + 1];
  if (previous !== undefined && t < JOINT_BLEND) {
    const ownWeight = smoothstep(0.5 + t / (2 * JOINT_BLEND));
    return { bones: [own, previous], weights: [ownWeight, 1 - ownWeight] };
  }
  if (next !== undefined && t > 1 - JOINT_BLEND) {
    const ownWeight = smoothstep(0.5 + (1 - t) / (2 * JOINT_BLEND));
    return { bones: [own, next], weights: [ownWeight, 1 - ownWeight] };
  }
  return { bones: [own, own], weights: [1, 0] };
}

/** Adds a semicircular end, sweeping clockwise from `startAngle`. Returns its rim. */
function addCap(
  builder: MeshBuilder,
  skeleton: Skeleton,
  bone: number,
  x: number,
  radius: number,
  startAngle: number,
  from: number,
  to: number,
): number[] {
  const rim: number[] = [];
  for (let s = 1; s < CAP_SEGMENTS; s++) {
    const angle = startAngle - (Math.PI * s) / CAP_SEGMENTS;
    const point = transformPoint(skeleton.bindWorld, bone, x + Math.cos(angle) * radius, Math.sin(angle) * radius);
    rim.push(builder.add(point, { bones: [bone, bone], weights: [1, 0] }));
  }
  const fan = [...rim, to];
  for (let i = 0; i + 1 < fan.length; i++) builder.triangle(from, fan[i + 1]!, fan[i]!);
  return rim;
}

class MeshBuilder {
  private readonly vertices: number[] = [];
  private readonly bones: number[] = [];
  private readonly weights: number[] = [];
  private readonly triangles: number[] = [];

  add(point: Vec2, influence: Influence): number {
    this.vertices.push(point.x, point.y);
    this.bones.push(...influence.bones);
    this.weights.push(...influence.weights);
    return this.vertices.length / 2 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.triangles.push(a, b, c);
  }

  build(outline: readonly number[]): SkinnedMesh {
    return {
      bind: Float64Array.from(this.vertices),
      bones: Uint16Array.from(this.bones),
      weights: Float64Array.from(this.weights),
      triangles: Uint16Array.from(this.triangles),
      outline: Uint16Array.from(outline),
    };
  }
}

/**
 * Linear blend skinning: each vertex is the weighted average of where its bones
 * would carry it. `out` needs the same length as `mesh.bind`.
 */
export function skinMesh(mesh: SkinnedMesh, skin: Float64Array, out: Float64Array): void {
  const { bind, bones, weights } = mesh;
  for (let v = 0, k = 0; v < bind.length; v += 2) {
    const x = bind[v]!;
    const y = bind[v + 1]!;
    let sx = 0;
    let sy = 0;
    for (let n = 0; n < INFLUENCES; n++, k++) {
      const w = weights[k]!;
      if (w === 0) continue;
      const m = bones[k]! * MAT;
      sx += w * (skin[m]! * x + skin[m + 2]! * y + skin[m + 4]!);
      sy += w * (skin[m + 1]! * x + skin[m + 3]! * y + skin[m + 5]!);
    }
    out[v] = sx;
    out[v + 1] = sy;
  }
}
