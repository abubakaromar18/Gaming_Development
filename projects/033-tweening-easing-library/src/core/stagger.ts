import { linear, type Easing } from "./easing";
import type { Rng } from "./rng";

/**
 * Where the wave starts:
 * "start" / "end" — a sweep from one side; "center" — ripples outward;
 * "edges" — closes inward; a number — ripples out from that index;
 * "random" — a shuffled order (needs an injected `rng`).
 */
export type StaggerFrom = "start" | "end" | "center" | "edges" | "random" | number;

export interface StaggerOptions {
  from?: StaggerFrom;
  /**
   * Shapes how delays are spread across the group: with `quadIn` the first
   * items fire close together and the gaps widen toward the end.
   */
  ease?: Easing;
  rng?: Rng;
}

/**
 * Returns a start delay for each of `count` items so a group animates as a
 * wave instead of in lockstep. With a linear `ease`, an item's delay is
 * `each × (its distance from the origin)`, so "start" spans
 * `each × (count - 1)` while "center" finishes in about half that.
 */
export function stagger(count: number, each: number, options: StaggerOptions = {}): number[] {
  if (!Number.isInteger(count) || count < 0) throw new RangeError(`count must be a non-negative integer, got ${count}`);
  if (!Number.isFinite(each) || each < 0) throw new RangeError(`each must be a finite number >= 0, got ${each}`);
  const from = options.from ?? "start";
  const ease = options.ease ?? linear;
  if (count === 0) return [];

  // Rank each item by how far it is from the origin, then turn ranks into delays.
  let distances: number[];
  if (from === "random") {
    if (!options.rng) throw new RangeError('stagger from "random" needs an rng');
    distances = shuffledRanks(count, options.rng);
  } else {
    const origin = originIndex(from, count);
    distances = Array.from({ length: count }, (_, i) => Math.abs(i - origin));
    if (from === "edges") {
      const max = Math.max(...distances);
      distances = distances.map((d) => max - d);
    }
  }

  const maxDistance = Math.max(...distances);
  const span = each * maxDistance;
  return distances.map((d) => (maxDistance === 0 ? 0 : span * ease(d / maxDistance)));
}

function originIndex(from: Exclude<StaggerFrom, "random">, count: number): number {
  switch (from) {
    case "start":
      return 0;
    case "end":
      return count - 1;
    case "center":
    case "edges":
      return (count - 1) / 2;
    default:
      if (!Number.isInteger(from) || from < 0 || from >= count) {
        throw new RangeError(`stagger origin index ${from} is out of range for ${count} items`);
      }
      return from;
  }
}

/** A Fisher-Yates shuffle of 0..count-1, so random delays stay evenly spaced. */
function shuffledRanks(count: number, rng: Rng): number[] {
  const ranks = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ranks[i], ranks[j]] = [ranks[j]!, ranks[i]!];
  }
  return ranks;
}
