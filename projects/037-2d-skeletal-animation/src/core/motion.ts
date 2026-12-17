/**
 * Motions are things that play: they own a playhead and can be sampled to a
 * delta pose. Layers work against this interface, so a single clip, a blend of
 * clips, and a frozen snapshot are interchangeable.
 */
import { eventsBetween, sampleClip, type Clip, type ClipEvent } from "./clip";
import { clamp, lerp } from "./math";
import { blendDelta, createDelta, type Pose } from "./pose";

export type EmitEvent = (event: ClipEvent, clip: Clip) => void;

export interface Motion {
  readonly name: string;
  /** True once a one-shot has reached its end. Loops never finish. */
  readonly finished: boolean;
  advance(dt: number, emit?: EmitEvent): void;
  sample(out: Pose): void;
}

export class ClipMotion implements Motion {
  private playhead: number;

  constructor(
    readonly clip: Clip,
    options: { speed?: number; startAt?: number } = {},
  ) {
    this.speed = options.speed ?? 1;
    this.playhead = options.startAt ?? 0;
    if (!(this.speed >= 0)) throw new RangeError("clip speed must be zero or more");
    if (!(this.playhead >= 0)) throw new RangeError("startAt must be zero or more");
  }

  private readonly speed: number;

  get name(): string {
    return this.clip.name;
  }

  get finished(): boolean {
    return !this.clip.loop && this.playhead >= this.clip.duration;
  }

  advance(dt: number, emit?: EmitEvent): void {
    const from = this.playhead;
    const to = from + dt * this.speed;
    this.playhead = this.clip.loop ? to : Math.min(to, this.clip.duration);
    if (emit) eventsBetween(this.clip, from, this.playhead, (event) => emit(event, this.clip));
  }

  sample(out: Pose): void {
    sampleClip(this.clip, this.playhead, out);
  }
}

export interface BlendPoint {
  /** Parameter value at which this clip plays alone. */
  readonly at: number;
  readonly clip: Clip;
}

/**
 * Blends looping clips along one parameter, typically ground speed.
 *
 * All clips share one normalised **phase** rather than one clock. Walk and run
 * have different lengths, so on a shared clock their footfalls would drift
 * apart and average into a shuffle. On a shared phase the left foot lands at
 * the same point in every clip, and the cycle length blends with the pose.
 *
 * Neighbouring clips should keep each bone within half a turn of each other,
 * as gaits do, because the blend between them always takes the short way round.
 */
export class BlendSpace1D implements Motion {
  readonly finished = false;
  private readonly points: readonly BlendPoint[];
  private readonly scratch: Pose;
  private phase = 0;
  private parameter: number;

  constructor(
    readonly name: string,
    boneCount: number,
    points: readonly BlendPoint[],
    parameter = points[0]?.at ?? 0,
  ) {
    if (points.length < 2) throw new RangeError("a blend space needs at least two clips");
    points.forEach((point, i) => {
      if (!point.clip.loop) throw new RangeError(`blend space clip "${point.clip.name}" must loop`);
      if (i > 0 && point.at <= points[i - 1]!.at) throw new RangeError("blend points must be in increasing order");
    });
    this.points = points;
    this.scratch = createDelta(boneCount);
    this.parameter = parameter;
  }

  setParameter(value: number): void {
    this.parameter = clamp(value, this.points[0]!.at, this.points.at(-1)!.at);
  }

  advance(dt: number, emit?: EmitEvent): void {
    const { from, to, weight } = this.mix();
    const before = this.phase;
    this.phase += dt / lerp(from.duration, to.duration, weight);
    if (!emit) return;
    // Only the dominant clip speaks, so one footfall is never heard twice.
    const clip = weight < 0.5 ? from : to;
    eventsBetween(clip, before * clip.duration, this.phase * clip.duration, (event) => emit(event, clip));
  }

  sample(out: Pose): void {
    const { from, to, weight } = this.mix();
    sampleClip(from, this.phase * from.duration, out);
    if (weight === 0) return;
    sampleClip(to, this.phase * to.duration, this.scratch);
    blendDelta(out, this.scratch, weight);
  }

  /** The two clips around the current parameter and the weight of the second. */
  private mix(): { from: Clip; to: Clip; weight: number } {
    let i = 0;
    while (i < this.points.length - 2 && this.parameter >= this.points[i + 1]!.at) i++;
    const a = this.points[i]!;
    const b = this.points[i + 1]!;
    return { from: a.clip, to: b.clip, weight: clamp((this.parameter - a.at) / (b.at - a.at), 0, 1) };
  }
}

/** A pose captured mid-blend. Lets a layer cap how many fades it tracks. */
export class FrozenMotion implements Motion {
  readonly name = "frozen";
  readonly finished = true;

  constructor(private readonly pose: Pose) {}

  advance(): void {}

  sample(out: Pose): void {
    out.set(this.pose);
  }
}
