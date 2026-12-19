import type { LegSpec } from "./leg";
import type { CreatureSpec } from "./spec";

/**
 * Body widths from a few control points along the body (0 = snout, 1 = tail
 * tip), linearly interpolated at each joint.
 */
export function profileFrom(joints: number, keys: readonly (readonly [number, number])[]): number[] {
  return Array.from({ length: joints }, (_, i) => {
    const t = i / (joints - 1);
    const next = keys.findIndex(([at]) => at >= t);
    if (next <= 0) return keys[Math.max(0, next)]![1];
    const [t0, w0] = keys[next - 1]!;
    const [t1, w1] = keys[next]!;
    return w0 + ((w1 - w0) * (t - t0)) / (t1 - t0);
  });
}

/** A left and right leg on the same joint, mirrored, in opposite gait groups. */
function legPair(anchor: number, leftGroup: number, template: Omit<LegSpec, "anchor" | "side" | "group">): LegSpec[] {
  return [
    { ...template, anchor, side: 1, group: leftGroup },
    { ...template, anchor, side: -1, group: 1 - leftGroup },
  ];
}

/**
 * Four legs on a long, swaying body. Front elbows point back and hind knees
 * forward, as in real lizards. Diagonal legs share a gait group, giving the
 * trotting sprawl gait of a gecko.
 */
export const LIZARD: CreatureSpec = {
  name: "lizard",
  spacing: 9,
  maxBend: 0.36,
  profile: profileFrom(18, [
    [0, 9],
    [0.06, 10],
    [0.13, 6.5],
    [0.24, 11],
    [0.38, 12.5],
    [0.5, 9],
    [0.7, 4],
    [1, 1.2],
  ]),
  legs: [
    ...legPair(4, 0, { segments: [15, 14], hip: 7, rest: { forward: 9, outward: 15 }, knee: "back" }),
    ...legPair(8, 1, { segments: [16, 15], hip: 6, rest: { forward: -3, outward: 16 }, knee: "forward" }),
  ],
  gait: {
    stepThreshold: 13,
    stepDuration: 0.1,
    stepHeight: 5,
    overshoot: 0.55,
    joinFraction: 0.4,
    emergencyFactor: 2.4,
    settleSpeed: 6,
    settleFraction: 0.25,
  },
  locomotion: {
    maxSpeed: 120,
    acceleration: 420,
    maxTurnRate: 4.2,
    minTurnRadius: 30,
    pivotRate: 1.2,
    stopRadius: 10,
    swayAmplitude: 0.22,
    swayWavelength: 75,
  },
};

/**
 * No legs at all: the slither is the head sway travelling down a long,
 * tightly constrained spine.
 */
export const SNAKE: CreatureSpec = {
  name: "snake",
  spacing: 6,
  maxBend: 0.3,
  profile: profileFrom(44, [
    [0, 7.5],
    [0.04, 8],
    [0.08, 5.5],
    [0.2, 8.5],
    [0.6, 8],
    [0.85, 4],
    [1, 0.8],
  ]),
  legs: [],
  locomotion: {
    maxSpeed: 85,
    acceleration: 200,
    maxTurnRate: 2.6,
    minTurnRadius: 26,
    pivotRate: 0.6,
    stopRadius: 12,
    swayAmplitude: 0.6,
    swayWavelength: 120,
  },
};

const CENTIPEDE_SEGMENTS = 22;

/**
 * Sixteen pairs of short legs. Pairs alternate which side starts, so the
 * two gait groups form the zig-zag of an arthropod's alternating gait.
 */
export const CENTIPEDE: CreatureSpec = {
  name: "centipede",
  spacing: 7,
  maxBend: 0.34,
  profile: profileFrom(CENTIPEDE_SEGMENTS, [
    [0, 5.5],
    [0.08, 6],
    [0.85, 5.5],
    [1, 3],
  ]),
  legs: Array.from({ length: 16 }, (_, k) =>
    legPair(k + 3, k % 2, { segments: [8, 9], hip: 4, rest: { forward: 2, outward: 10 }, knee: "back" }),
  ).flat(),
  gait: {
    stepThreshold: 7,
    stepDuration: 0.07,
    stepHeight: 2.5,
    overshoot: 0.5,
    joinFraction: 0.3,
    emergencyFactor: 2.5,
    settleSpeed: 5,
    settleFraction: 0.3,
  },
  locomotion: {
    maxSpeed: 75,
    acceleration: 500,
    maxTurnRate: 3.6,
    minTurnRadius: 24,
    pivotRate: 0.4,
    stopRadius: 8,
    swayAmplitude: 0.05,
    swayWavelength: 40,
  },
};

export const SPECIES: readonly CreatureSpec[] = [LIZARD, SNAKE, CENTIPEDE];
