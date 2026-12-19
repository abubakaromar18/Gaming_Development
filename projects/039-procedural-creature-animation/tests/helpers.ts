import { Creature, distance, type Vec2 } from "../src/core";

export const STEP = 1 / 120;

export function segmentLengths(joints: readonly Vec2[]): number[] {
  return joints.slice(1).map((joint, i) => distance(joints[i]!, joint));
}

/** Run `creature` for `seconds`, calling `onTick` after each fixed step. */
export function simulate(
  creature: Creature,
  seconds: number,
  target: (time: number) => Vec2 | null,
  onTick: (time: number) => void = () => {},
): void {
  const ticks = Math.round(seconds / STEP);
  for (let i = 1; i <= ticks; i++) {
    const time = i * STEP;
    creature.update(target(time), STEP);
    onTick(time);
  }
}
