/**
 * The authored rig format, plain JSON. Angles are degrees because people write
 * these; the loader converts them. Transforms in clips are offsets from bind.
 */
import type { Curve } from "./track";

/** [time, degrees, curve?] */
export type RotateKey = readonly [number, number] | readonly [number, number, Curve];
/** [time, x, y, curve?] */
export type VectorKey = readonly [number, number, number] | readonly [number, number, number, Curve];

export interface BoneTracksSource {
  readonly rotate?: readonly RotateKey[];
  readonly translate?: readonly VectorKey[];
  readonly scale?: readonly VectorKey[];
}

export interface ClipSource {
  readonly duration: number;
  readonly loop: boolean;
  /** Curve for keys that do not name one. Defaults to "smooth". */
  readonly curve?: Curve;
  readonly bones: Readonly<Record<string, BoneTracksSource>>;
  readonly events?: readonly { readonly time: number; readonly name: string; readonly bone?: string }[];
}

export interface BoneSource {
  readonly name: string;
  readonly parent?: string;
  readonly x?: number;
  readonly y?: number;
  readonly rotation?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly length?: number;
}

/** Exactly one of `ellipse` ([x, y, rx, ry]), `polygon`, or `limb` describes the art. */
export interface SlotSource {
  readonly name: string;
  readonly color: string;
  readonly bone?: string;
  readonly ellipse?: readonly [number, number, number, number];
  readonly polygon?: readonly (readonly [number, number])[];
  readonly limb?: { readonly chain: readonly string[]; readonly radii: readonly number[]; readonly rings?: number };
}

export interface RigSource {
  readonly name: string;
  readonly bones: readonly BoneSource[];
  readonly clips: Readonly<Record<string, ClipSource>>;
  readonly masks?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly slots?: readonly SlotSource[];
  readonly skins?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}
