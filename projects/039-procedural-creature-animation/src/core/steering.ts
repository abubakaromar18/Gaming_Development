import { add, angleOf, approach, clamp, fromAngle, length, sub, wrapAngle, type Vec2 } from "./vec";

export interface LocomotionSpec {
  readonly maxSpeed: number;
  readonly acceleration: number;
  /** Radians per second the head can turn. */
  readonly maxTurnRate: number;
  /**
   * Tightest circle the head may trace. Turning is limited to
   * speed / minTurnRadius, so the head never curls tighter than the spine
   * behind it can bend; otherwise the body is dragged sideways and the feet
   * are torn out of place.
   */
  readonly minTurnRadius: number;
  /** Radians per second the creature can still turn on the spot, when slow. */
  readonly pivotRate: number;
  /** Close enough: the creature stops this far from its target. */
  readonly stopRadius: number;
  /** Side-to-side sway of the head, radians, as a sine over distance travelled. */
  readonly swayAmplitude: number;
  /** Distance covered per full sway cycle. */
  readonly swayWavelength: number;
}

export interface MoverState {
  readonly position: Vec2;
  /** Direction the creature is steering toward. */
  readonly heading: number;
  /** Heading plus sway: where the head actually points and moves this tick. */
  readonly facing: number;
  readonly speed: number;
  /** Total distance moved, which drives the sway so a resting creature is still. */
  readonly travelled: number;
}

export function createMover(position: Vec2, heading: number): MoverState {
  return { position, heading, facing: heading, speed: 0, travelled: 0 };
}

/**
 * Seek-and-arrive steering with a turn-rate limit. The heading turns at most
 * `maxTurnRate * dt`, and no faster than the current speed allows for
 * `minTurnRadius`, except for a slow pivot when nearly stopped.
 *
 * The sway is what makes a snake slither: the head's direction of travel
 * swings side to side and the spine's follow-the-leader constraint
 * propagates that wave down the body for free.
 */
export function steer(state: MoverState, target: Vec2 | null, spec: LocomotionSpec, dt: number): MoverState {
  let heading = state.heading;
  let desiredSpeed = 0;
  if (target) {
    const toTarget = sub(target, state.position);
    const dist = length(toTarget);
    if (dist > spec.stopRadius) {
      const error = wrapAngle(angleOf(toTarget) - heading);
      const turnRate = Math.max(spec.pivotRate, Math.min(spec.maxTurnRate, state.speed / spec.minTurnRadius));
      heading = wrapAngle(heading + clamp(error, -turnRate * dt, turnRate * dt));
      // Head for targets within 60 degrees of the nose, faster the better
      // aligned. Anything wider is pivoted toward first: a target inside the
      // turning circle can never be reached by turning harder, which is how
      // naive steering ends up orbiting it. Far-off targets are the
      // exception, swept round in a quarter-speed arc.
      const roomToSweep = clamp((dist - 2 * spec.minTurnRadius) / (2 * spec.minTurnRadius), 0, 1);
      const alignment = Math.max(clamp(2 * Math.cos(error) - 1, 0, 1), 0.25 * roomToSweep);
      // Arrive: never go faster than can be braked to a stop at the stop
      // radius, v = sqrt(2 a d), so the creature halts in finite time.
      const braking = Math.sqrt(2 * spec.acceleration * (dist - spec.stopRadius));
      desiredSpeed = Math.min(spec.maxSpeed, braking) * alignment;
    }
  }
  const speed = approach(state.speed, desiredSpeed, spec.acceleration * dt);
  const travelled = state.travelled + speed * dt;
  const facing = wrapAngle(heading + spec.swayAmplitude * Math.sin((2 * Math.PI * travelled) / spec.swayWavelength));
  return { position: add(state.position, fromAngle(facing, speed * dt)), heading, facing, speed, travelled };
}
