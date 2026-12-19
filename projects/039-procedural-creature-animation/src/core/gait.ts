/**
 * Gait planning: deciding *which* legs may lift this tick.
 *
 * A leg wants to step once its planted foot has fallen `threshold` behind
 * where it would rest. Letting every leg act on that alone makes creatures
 * hop or drag both legs on one side at once, so legs are sorted into groups:
 * a lizard's diagonal pairs (front-left with hind-right) or a centipede's
 * alternating sides. Only one group is in the air at a time, which keeps the
 * body supported and produces the familiar trot.
 */
export interface GaitLeg {
  readonly group: number;
  readonly stepping: boolean;
  /** Distance from the planted foot to its current rest position. */
  readonly stretch: number;
  /** The leg is nearly straight; waiting any longer would tear the foot loose. */
  readonly strained: boolean;
}

export interface GaitRules {
  readonly threshold: number;
  /**
   * Once a group starts stepping, its other legs come along if they are at
   * least this fraction of the threshold away, so pairs stay in phase.
   */
  readonly joinFraction: number;
  /**
   * A leg this many thresholds behind, or a strained one, steps immediately,
   * ignoring groups, so a hard turn or lunge never leaves a foot stranded.
   */
  readonly emergencyFactor: number;
}

/** Indices of the legs that should begin a step now, in ascending order. */
export function chooseSteps(legs: readonly GaitLeg[], rules: GaitRules): number[] {
  const starting = new Set<number>();
  legs.forEach((leg, i) => {
    if (!leg.stepping && (leg.strained || leg.stretch > rules.threshold * rules.emergencyFactor)) starting.add(i);
  });

  const airborne = legs.some((leg) => leg.stepping);
  if (!airborne) {
    // The group whose worst leg is furthest past the threshold goes first.
    let group = -1;
    let worst = rules.threshold;
    for (const leg of legs) {
      if (leg.stretch > worst) {
        worst = leg.stretch;
        group = leg.group;
      }
    }
    if (group >= 0) {
      legs.forEach((leg, i) => {
        if (leg.group === group && leg.stretch >= rules.threshold * rules.joinFraction) starting.add(i);
      });
    }
  }
  return [...starting].sort((a, b) => a - b);
}
