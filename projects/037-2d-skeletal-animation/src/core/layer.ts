/** One track of the mixer: a stack of cross-fading motions with its own mask. */
import { smoothstep } from "./math";
import { FrozenMotion, type EmitEvent, type Motion } from "./motion";
import { addDelta, blendDelta, createDelta, type Pose } from "./pose";

export type LayerMode = "override" | "additive";

export interface LayerOptions {
  readonly mode?: LayerMode;
  /** Per-bone influence, from Skeleton.maskFrom. Omit to affect every bone. */
  readonly mask?: Float64Array;
}

export interface PlayOptions {
  /** Cross-fade time in seconds. */
  readonly fade?: number;
  /** What a one-shot does at its end: hold its last pose, or fade the layer out. */
  readonly onEnd?: "hold" | "release";
}

interface Entry {
  readonly motion: Motion;
  readonly fade: number;
  readonly releaseOnEnd: boolean;
  /** Fade progress, 0..1 and linear. Eased only when used as a weight. */
  progress: number;
  /** Rotation direction each bone is fading in; see blendDelta. */
  readonly gaps: Float64Array;
}

const DEFAULT_FADE = 0.2;
const MAX_ENTRIES = 4;

const ramp = (seconds: number, dt: number): number => (seconds > 0 ? dt / seconds : 1);

export class Layer {
  private entries: Entry[] = [];
  /** How much the whole layer contributes, fading in on play and out on release. */
  private presence = 0;
  private releasing = false;
  private presenceFade = 0;
  /** Like Entry.gaps, for fading the whole layer over the ones below. */
  private readonly gaps: Float64Array;
  private readonly composite: Pose;
  private readonly scratch: Pose;

  constructor(
    private readonly boneCount: number,
    private readonly options: LayerOptions = {},
  ) {
    this.gaps = new Float64Array(boneCount);
    this.composite = createDelta(boneCount);
    this.scratch = createDelta(boneCount);
  }

  /** The motion most recently started, or null while idle or fading out. */
  get current(): Motion | null {
    return this.releasing ? null : (this.entries.at(-1)?.motion ?? null);
  }

  /**
   * Cross-fades to `motion`. The new motion fades in over whatever is already
   * showing, so interrupting a fade halfway never pops.
   */
  play(motion: Motion, { fade = DEFAULT_FADE, onEnd = "hold" }: PlayOptions = {}): void {
    if (!(fade >= 0)) throw new RangeError("fade must be zero or more");
    if (this.entries.some((entry) => entry.motion === motion)) {
      throw new Error(`motion "${motion.name}" is already playing on this layer; create a new one`);
    }
    const wasSilent = this.entries.length === 0;
    if (this.entries.length >= MAX_ENTRIES) this.freeze();
    // With nothing underneath to fade from, the layer's presence does the fading.
    const progress = wasSilent || fade === 0 ? 1 : 0;
    this.entries.push({ motion, fade, releaseOnEnd: onEnd === "release", progress, gaps: new Float64Array(this.boneCount) });
    this.releasing = false;
    this.presenceFade = fade;
    if (fade === 0) this.presence = 1;
  }

  /** Fades the layer out, revealing the layers below. */
  release(fade = DEFAULT_FADE): void {
    if (this.entries.length === 0) return;
    this.releasing = true;
    this.presenceFade = fade;
  }

  update(dt: number, emit: EmitEvent): void {
    const top = this.entries.at(-1);
    if (!top) return;
    for (const entry of this.entries) {
      // Motions on their way out stay silent: their footsteps are no longer real.
      entry.motion.advance(dt, entry === top && !this.releasing ? emit : undefined);
      entry.progress = Math.min(1, entry.progress + ramp(entry.fade, dt));
    }
    this.dropCovered();
    if (top.releaseOnEnd && top.motion.finished && !this.releasing) this.release(top.fade);

    const step = ramp(this.presenceFade, dt);
    this.presence = this.releasing ? Math.max(0, this.presence - step) : Math.min(1, this.presence + step);
    if (this.releasing && this.presence === 0) {
      this.entries = [];
      this.releasing = false;
    }
  }

  /** Mixes this layer into the pose built by the layers below. */
  applyTo(pose: Pose): void {
    if (this.entries.length === 0) return;
    this.sampleEntries();
    const weight = smoothstep(this.presence);
    if (this.options.mode === "additive") addDelta(pose, this.composite, weight, this.options.mask);
    else blendDelta(pose, this.composite, weight, this.options.mask, this.gaps);
  }

  private sampleEntries(): void {
    this.entries.forEach((entry, i) => {
      if (i === 0) {
        entry.motion.sample(this.composite);
        return;
      }
      entry.motion.sample(this.scratch);
      blendDelta(this.composite, this.scratch, smoothstep(entry.progress), undefined, entry.gaps);
    });
  }

  /** Once an entry is fully faded in, nothing beneath it can show. */
  private dropCovered(): void {
    const covering = this.entries.findLastIndex((entry) => entry.progress >= 1);
    if (covering > 0) this.entries.splice(0, covering);
  }

  /** Collapses the stack to the pose on screen, bounding work under button mashing. */
  private freeze(): void {
    this.sampleEntries();
    const snapshot = createDelta(this.boneCount);
    snapshot.set(this.composite);
    this.entries = [{ motion: new FrozenMotion(snapshot), fade: 0, releaseOnEnd: false, progress: 1, gaps: new Float64Array(this.boneCount) }];
  }
}
