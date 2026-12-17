/** Runs one character: layers in, world-space bone matrices out. */
import type { ClipEvent } from "./clip";
import { computeSkinMatrices, computeWorld } from "./kinematics";
import { Layer, type LayerOptions } from "./layer";
import { matrices, setTransform } from "./math";
import { addDelta, applyToBind, createDelta, resetDelta, type Pose } from "./pose";
import type { Skeleton } from "./skeleton";

export interface AnimationEvent extends ClipEvent {
  readonly clip: string;
}

export class Animator {
  /** Absolute parent-relative transforms from the last `evaluate`. */
  readonly local: Pose;
  /** World matrix per bone from the last `evaluate`. */
  readonly world: Float64Array;
  /** Matrices that carry bind-pose vertices to the current pose. */
  readonly skin: Float64Array;
  /** Where the character stands and which way it faces. */
  readonly placement = matrices(1);
  /** Hand-made adjustments added after all layers, e.g. by a pose editor. */
  readonly offsets: Pose;
  private readonly delta: Pose;
  private readonly layers: Layer[] = [];

  constructor(readonly skeleton: Skeleton) {
    this.local = createDelta(skeleton.size);
    this.offsets = createDelta(skeleton.size);
    this.delta = createDelta(skeleton.size);
    this.world = matrices(skeleton.size);
    this.skin = matrices(skeleton.size);
    this.place(0, 0);
    this.evaluate();
  }

  /** Adds a layer on top of the existing ones. Later layers apply last. */
  addLayer(options?: LayerOptions): Layer {
    const layer = new Layer(this.skeleton.size, options);
    this.layers.push(layer);
    return layer;
  }

  /** `facing` is an x scale: 1 as authored, -1 mirrored, anything between mid-turn. */
  place(x: number, y: number, facing = 1): void {
    setTransform(this.placement, 0, x, y, 0, facing, 1);
  }

  /** Advances playheads and fades. Returns the events that were crossed. */
  update(dt: number): AnimationEvent[] {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError(`dt must be a finite, non-negative number, got ${dt}`);
    const events: AnimationEvent[] = [];
    for (const layer of this.layers) {
      layer.update(dt, (event, clip) => events.push({ ...event, clip: clip.name }));
    }
    return events;
  }

  /**
   * Rebuilds the pose: mix layers, add to bind, then forward kinematics.
   * Reuses its buffers, so calling it every frame allocates no arrays.
   */
  evaluate(): void {
    resetDelta(this.delta);
    for (const layer of this.layers) layer.applyTo(this.delta);
    addDelta(this.delta, this.offsets, 1);
    applyToBind(this.skeleton, this.delta, this.local);
    computeWorld(this.skeleton, this.local, this.placement, this.world);
    computeSkinMatrices(this.skeleton, this.world, this.skin);
  }
}
