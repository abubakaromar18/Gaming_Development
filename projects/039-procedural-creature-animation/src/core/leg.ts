import { solveFabrik, type FabrikResult } from "./fabrik";
import { lerp, type Vec2 } from "./vec";

/** Which way the middle joint points relative to the body: elbows back, knees forward. */
export type KneeDirection = "back" | "forward";

export interface LegSpec {
  /** Spine joint the leg hangs from. */
  readonly anchor: number;
  /** +1 for the leg on the body's left (toward +normal), -1 for the right. */
  readonly side: 1 | -1;
  /** Segment lengths from hip to foot. */
  readonly segments: readonly number[];
  /** Sideways distance from the spine joint to the hip. */
  readonly hip: number;
  /** Where the foot rests relative to the hip, in the body's frame. */
  readonly rest: { readonly forward: number; readonly outward: number };
  readonly knee: KneeDirection;
  /** Gait group; only one group steps at a time. */
  readonly group: number;
}

export interface StepShape {
  readonly duration: number;
  /** Peak lift, which the renderer shows as a larger foot and offset shadow. */
  readonly height: number;
}

const IK = { tolerance: 0.05, maxIterations: 8 } as const;

/**
 * Ease-out: the foot snaps off the ground at full speed and settles gently
 * onto its landing spot. Starting slowly would leave an already stretched
 * leg dragging for the first frames of the step.
 */
const ease = (t: number): number => t * (2 - t);

/**
 * One procedurally animated leg. The foot is either planted, fixed in the
 * world while the body moves over it, or stepping along an arc from where it
 * lifted to where the gait planner told it to land. The joints are re-solved
 * with FABRIK every tick from the hip to the foot.
 */
export class Leg {
  readonly joints: Vec2[];
  private footPosition: Vec2;
  private from: Vec2;
  private to: Vec2;
  private progress = 1;
  private currentLift = 0;

  constructor(
    readonly spec: LegSpec,
    hip: Vec2,
    foot: Vec2,
  ) {
    this.footPosition = foot;
    this.from = foot;
    this.to = foot;
    this.joints = spec.segments.reduce<Vec2[]>((chain, _, i) => [...chain, lerp(hip, foot, (i + 1) / spec.segments.length)], [hip]);
  }

  get foot(): Vec2 {
    return this.footPosition;
  }

  get stepping(): boolean {
    return this.progress < 1;
  }

  /** 0 when planted, rising to the step height mid-stride. */
  get lift(): number {
    return this.currentLift;
  }

  /** Fraction of the current step still to go; 0 when planted. */
  get remaining(): number {
    return 1 - this.progress;
  }

  /** Where the current or most recent step lands. */
  get landing(): Vec2 {
    return this.to;
  }

  /** The sign FABRIK should keep interior joints on, derived from side and knee direction. */
  get bendSign(): 1 | -1 {
    return (this.spec.side * (this.spec.knee === "back" ? 1 : -1)) as 1 | -1;
  }

  beginStep(target: Vec2): void {
    this.from = this.footPosition;
    this.to = target;
    this.progress = 0;
  }

  /**
   * Move the landing spot of a step in flight. The body keeps turning while
   * the foot is in the air, so the spot chosen at lift-off is stale by the
   * time it lands.
   */
  retarget(target: Vec2): void {
    if (this.stepping) this.to = target;
  }

  /** Advance a step in flight. Planted feet never move. */
  advance(dt: number, shape: StepShape): void {
    if (!this.stepping) return;
    this.progress = Math.min(1, this.progress + dt / shape.duration);
    this.footPosition = lerp(this.from, this.to, ease(this.progress));
    this.currentLift = this.stepping ? shape.height * Math.sin(Math.PI * this.progress) : 0;
  }

  /** Re-solve the leg from the hip to the foot. */
  pose(hip: Vec2): FabrikResult {
    this.joints[0] = hip;
    return solveFabrik(this.joints, this.spec.segments, this.footPosition, { ...IK, bendSign: this.bendSign });
  }
}
