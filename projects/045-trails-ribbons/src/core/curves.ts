import { clamp } from "./vec";

/**
 * A curve maps a point's life (0 = head, 1 = tail end) to a multiplier.
 * Width and alpha curves are what make a ribbon read as a comet, a laser,
 * or a sword swoosh; the geometry code is the same for all of them.
 */
export type Curve = (life: number) => number;

export const constant =
  (value: number): Curve =>
  () =>
    value;

/** (1 - life)^power: full at the head, zero at the tail. Higher powers fade faster. */
export const fadeOut =
  (power: number): Curve =>
  (life) =>
    Math.pow(1 - clamp(life, 0, 1), power);

/** Stay at 1 until `hold`, then fall linearly to 0 at the tail. */
export const holdThenFade =
  (hold: number): Curve =>
  (life) =>
    life <= hold ? 1 : clamp((1 - life) / (1 - hold), 0, 1);

/** Rise from 0 to 1 over the first `attack` of the length, then fade with `power`: a pointed head. */
export const pointedHead =
  (attack: number, power: number): Curve =>
  (life) =>
    life < attack ? life / attack : Math.pow(1 - (life - attack) / (1 - attack), power);
