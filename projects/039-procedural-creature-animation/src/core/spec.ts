import { chainLength } from "./fabrik";
import type { LegSpec } from "./leg";
import type { LocomotionSpec } from "./steering";

export interface GaitSpec {
  /** A planted foot this far from its rest position wants to step. */
  readonly stepThreshold: number;
  readonly stepDuration: number;
  readonly stepHeight: number;
  /** Land this many thresholds ahead of the predicted rest spot. */
  readonly overshoot: number;
  readonly joinFraction: number;
  readonly emergencyFactor: number;
  /** Below this speed the creature is "standing" and tidies its feet... */
  readonly settleSpeed: number;
  /** ...stepping once a foot is this fraction of the threshold out of place. */
  readonly settleFraction: number;
}

/** Everything that makes a lizard a lizard. Plain data: no code, no rendering. */
export interface CreatureSpec {
  readonly name: string;
  readonly spacing: number;
  readonly maxBend: number;
  /** Half-width of the body at each spine joint; its length sets the joint count. */
  readonly profile: readonly number[];
  readonly legs: readonly LegSpec[];
  /** How the legs step; required exactly when there are legs. */
  readonly gait?: GaitSpec;
  readonly locomotion: LocomotionSpec;
}

export class SpecError extends Error {
  constructor(
    readonly path: string,
    detail: string,
  ) {
    super(`${path}: ${detail}`);
    this.name = "SpecError";
  }
}

function positive(path: string, value: number): void {
  if (!(Number.isFinite(value) && value > 0)) throw new SpecError(path, `must be a positive number, got ${value}`);
}

function nonNegative(path: string, value: number): void {
  if (!(Number.isFinite(value) && value >= 0)) throw new SpecError(path, `must be zero or more, got ${value}`);
}

function within(path: string, value: number, min: number, max: number): void {
  if (!(Number.isFinite(value) && value >= min && value <= max)) {
    throw new SpecError(path, `must be between ${min} and ${max}, got ${value}`);
  }
}

/**
 * Check a spec once, up front, with errors that name the offending field.
 * The per-tick code can then trust every index and divisor it uses.
 */
export function validateSpec(spec: CreatureSpec): CreatureSpec {
  if (spec.name.trim() === "") throw new SpecError("name", "must not be empty");
  positive("spacing", spec.spacing);
  within("maxBend", spec.maxBend, 1e-6, Math.PI - 1e-6);
  if (spec.profile.length < 2) throw new SpecError("profile", `needs at least 2 widths, got ${spec.profile.length}`);
  spec.profile.forEach((width, i) => nonNegative(`profile[${i}]`, width));
  positive("profile[0]", spec.profile[0]!);

  // On a curve, the inner flank between two joints shortens by roughly
  // width * bend. Past `spacing` it would run backwards and the outline
  // would fold through itself, so reject such specs instead of drawing them.
  const widest = Math.max(...spec.profile);
  if (widest * spec.maxBend >= spec.spacing) {
    throw new SpecError("maxBend", `widest half-width ${widest} × maxBend ${spec.maxBend} must stay below spacing ${spec.spacing}`);
  }

  spec.legs.forEach((leg, i) => {
    const path = `legs[${i}]`;
    if (!Number.isInteger(leg.anchor) || leg.anchor < 0 || leg.anchor >= spec.profile.length) {
      throw new SpecError(`${path}.anchor`, `must be a joint index from 0 to ${spec.profile.length - 1}, got ${leg.anchor}`);
    }
    if (leg.side !== 1 && leg.side !== -1) throw new SpecError(`${path}.side`, `must be 1 or -1, got ${leg.side}`);
    if (leg.segments.length === 0) throw new SpecError(`${path}.segments`, "needs at least one segment");
    leg.segments.forEach((len, k) => positive(`${path}.segments[${k}]`, len));
    nonNegative(`${path}.hip`, leg.hip);
    if (!Number.isInteger(leg.group) || leg.group < 0) throw new SpecError(`${path}.group`, `must be a non-negative integer, got ${leg.group}`);
    const restReach = Math.hypot(leg.rest.forward, leg.rest.outward);
    if (!(restReach < chainLength(leg.segments))) {
      throw new SpecError(`${path}.rest`, `rest foot is ${restReach.toFixed(1)} from the hip but the leg is only ${chainLength(leg.segments)} long`);
    }
  });

  const g = spec.gait;
  if (!g) {
    if (spec.legs.length > 0) throw new SpecError("gait", "is required for a creature with legs");
  } else {
    validateGait(g);
  }
  validateLocomotion(spec.locomotion);
  const tightest = spec.spacing / spec.maxBend;
  if (spec.locomotion.minTurnRadius < tightest) {
    throw new SpecError(
      "locomotion.minTurnRadius",
      `${spec.locomotion.minTurnRadius} is tighter than the spine can curl (spacing / maxBend = ${tightest.toFixed(1)})`,
    );
  }
  return spec;
}

function validateGait(g: GaitSpec): void {
  positive("gait.stepThreshold", g.stepThreshold);
  positive("gait.stepDuration", g.stepDuration);
  nonNegative("gait.stepHeight", g.stepHeight);
  nonNegative("gait.overshoot", g.overshoot);
  within("gait.joinFraction", g.joinFraction, 0, 1);
  if (!(g.emergencyFactor > 1)) throw new SpecError("gait.emergencyFactor", `must be greater than 1, got ${g.emergencyFactor}`);
  nonNegative("gait.settleSpeed", g.settleSpeed);
  within("gait.settleFraction", g.settleFraction, 1e-6, 1);
}

function validateLocomotion(m: LocomotionSpec): void {
  positive("locomotion.maxSpeed", m.maxSpeed);
  positive("locomotion.acceleration", m.acceleration);
  positive("locomotion.maxTurnRate", m.maxTurnRate);
  positive("locomotion.minTurnRadius", m.minTurnRadius);
  within("locomotion.pivotRate", m.pivotRate, 0, m.maxTurnRate);
  nonNegative("locomotion.stopRadius", m.stopRadius);
  nonNegative("locomotion.swayAmplitude", m.swayAmplitude);
  positive("locomotion.swayWavelength", m.swayWavelength);
}
