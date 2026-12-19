import { bodyOutline } from "./body";
import { chainLength } from "./fabrik";
import { chooseSteps } from "./gait";
import { Leg, type LegSpec } from "./leg";
import { validateSpec, type CreatureSpec, type GaitSpec } from "./spec";
import { Spine } from "./spine";
import { createMover, steer, type MoverState } from "./steering";
import { add, fromAngle, length, normalize, scale, sub, ZERO, type Vec2 } from "./vec";

/** Where a leg attaches and where its foot would like to be, this tick. */
export interface LegFrame {
  readonly hip: Vec2;
  readonly rest: Vec2;
}

/** Step targets stay inside this fraction of the leg's length, so legs land bent. */
const MAX_EXTENSION = 0.9;
/** A planted leg stretched past this fraction of its length steps at once. */
const STRAIN = 0.96;

/**
 * A complete procedurally animated creature. Each tick runs four stages, in
 * order, and nothing else:
 *
 *   1. steer:  the head moves toward a target (or stops) under speed and
 *              turn-rate limits
 *   2. spine:  the body follows the head under distance and angle constraints
 *   3. gait:   steps in flight advance; the planner lifts legs that have
 *              fallen behind, one group at a time
 *   4. IK:     every leg is solved from its hip to its foot with FABRIK
 *
 * There are no keyframes anywhere: the walk is an emergent result of the
 * body moving and the feet refusing to slide.
 */
export class Creature {
  readonly spine: Spine;
  readonly legs: Leg[];
  private mover: MoverState;
  private bodyVelocity: Vec2 = ZERO;

  constructor(
    readonly spec: CreatureSpec,
    position: Vec2,
    heading: number,
  ) {
    validateSpec(spec);
    this.spine = new Spine(spec.profile.length, position, heading, { spacing: spec.spacing, maxBend: spec.maxBend });
    this.mover = createMover(position, heading);
    this.legs = spec.legs.map((legSpec) => {
      const frame = this.frameFor(legSpec);
      const leg = new Leg(legSpec, frame.hip, frame.rest);
      leg.pose(frame.hip);
      return leg;
    });
  }

  get position(): Vec2 {
    return this.mover.position;
  }

  get facing(): number {
    return this.mover.facing;
  }

  get speed(): number {
    return this.mover.speed;
  }

  get velocity(): Vec2 {
    return this.bodyVelocity;
  }

  update(target: Vec2 | null, dt: number): void {
    if (!(dt > 0 && Number.isFinite(dt))) throw new RangeError(`dt must be a positive number, got ${dt}`);
    const before = this.mover.position;
    this.mover = steer(this.mover, target, this.spec.locomotion, dt);
    this.spine.follow(this.mover.position, this.mover.facing);
    this.bodyVelocity = scale(sub(this.mover.position, before), 1 / dt);
    this.updateLegs(dt);
  }

  private updateLegs(dt: number): void {
    const { gait } = this.spec;
    if (!gait) return;
    const frames = this.legs.map((leg) => this.frameFor(leg.spec));
    this.legs.forEach((leg, i) => {
      leg.retarget(this.stepTarget(leg.spec, frames[i]!, gait, leg.remaining * gait.stepDuration));
      leg.advance(dt, { duration: gait.stepDuration, height: gait.stepHeight });
    });

    const standing = this.mover.speed < gait.settleSpeed;
    const threshold = standing ? gait.stepThreshold * gait.settleFraction : gait.stepThreshold;
    const starting = chooseSteps(
      this.legs.map((leg, i) => ({
        group: leg.spec.group,
        stepping: leg.stepping,
        stretch: length(sub(leg.foot, frames[i]!.rest)),
        strained: length(sub(leg.foot, frames[i]!.hip)) > chainLength(leg.spec.segments) * STRAIN,
      })),
      {
        threshold,
        joinFraction: gait.joinFraction,
        // Standing lowers the step threshold, but not the emergency distance.
        emergencyFactor: (gait.stepThreshold * gait.emergencyFactor) / threshold,
      },
    );
    for (const i of starting) this.legs[i]!.beginStep(this.stepTarget(this.legs[i]!.spec, frames[i]!, gait, gait.stepDuration));

    this.legs.forEach((leg, i) => leg.pose(frames[i]!.hip));
  }

  /** Hip and rest positions for every leg, for debug drawing. */
  legFrames(): LegFrame[] {
    return this.legs.map((leg) => this.frameFor(leg.spec));
  }

  outline(): Vec2[] {
    return bodyOutline(this.spine, this.spec.profile);
  }

  private frameFor(leg: LegSpec): LegFrame {
    const angle = this.spine.tangentAt(leg.anchor);
    const outward = fromAngle(angle + (leg.side * Math.PI) / 2);
    const hip = add(this.spine.joints[leg.anchor]!, scale(outward, leg.hip));
    const rest = add(hip, add(fromAngle(angle, leg.rest.forward), scale(outward, leg.rest.outward)));
    return { hip, rest };
  }

  /**
   * Land where the rest spot will be in `lead` seconds, when the step
   * finishes, plus a little extra in the direction of travel, so the foot
   * spends its stance sweeping from in front of the hip to behind it rather
   * than only trailing.
   */
  private stepTarget(leg: LegSpec, frame: LegFrame, gait: GaitSpec, lead: number): Vec2 {
    const { stepThreshold, overshoot } = gait;
    const travel = scale(this.bodyVelocity, lead);
    const ahead = scale(normalize(this.bodyVelocity), stepThreshold * overshoot);
    const target = add(add(frame.rest, travel), ahead);

    const futureHip = add(frame.hip, travel);
    const offset = sub(target, futureHip);
    const limit = chainLength(leg.segments) * MAX_EXTENSION;
    return length(offset) > limit ? add(futureHip, scale(normalize(offset), limit)) : target;
  }
}
