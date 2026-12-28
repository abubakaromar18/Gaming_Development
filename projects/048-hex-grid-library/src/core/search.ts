/**
 * Movement on hexes: A* pathfinding and movement-range flood fill.
 *
 * Both take a `StepCost` function instead of a map type, so the same search works
 * on a HexMap, a procedurally generated infinite world, or a test fixture. A cost
 * of `Infinity` means the step is impossible (wall, water, off the map).
 */
import { MinHeap } from "./heap";
import { distance, equals, hexKey, neighbors, type Hex } from "./hex";

/** Cost to step from `from` into its neighbour `to`. Must be ≥ 0; `Infinity` blocks the step. */
export type StepCost = (from: Hex, to: Hex) => number;

export interface PathOptions {
  /**
   * The cheapest possible single step. The heuristic is `distance × minStepCost`,
   * which never overestimates as long as no step costs less than this, so A*
   * still returns the cheapest path. Defaults to 1.
   */
  readonly minStepCost?: number;
  /** Safety limit on expanded hexes, so an unreachable goal on an unbounded world returns instead of hanging. */
  readonly maxExpansions?: number;
}

export interface PathResult {
  /** Start to goal, both included. */
  readonly path: Hex[];
  readonly cost: number;
  /** How many hexes were expanded: a measure of how hard the search worked. */
  readonly expanded: number;
}

const DEFAULT_MAX_EXPANSIONS = 100_000;

function stepCost(cost: StepCost, from: Hex, to: Hex): number {
  const c = cost(from, to);
  if (Number.isNaN(c) || c < 0) throw new RangeError(`step cost must be ≥ 0, got ${c} for ${hexKey(from)} → ${hexKey(to)}`);
  return c;
}

/**
 * A* from `start` to `goal`. Returns `null` when the goal can't be reached, or
 * when `maxExpansions` runs out first.
 *
 * Hex distance is the perfect heuristic on an open, uniform-cost grid, so A*
 * walks almost straight to the goal there and only spreads out around obstacles.
 */
export function findPath(start: Hex, goal: Hex, cost: StepCost, options: PathOptions = {}): PathResult | null {
  const minStep = options.minStepCost ?? 1;
  const maxExpansions = options.maxExpansions ?? DEFAULT_MAX_EXPANSIONS;
  if (!(minStep >= 0) || !Number.isFinite(minStep)) throw new RangeError(`minStepCost must be finite and ≥ 0, got ${minStep}`);
  if (!Number.isInteger(maxExpansions) || maxExpansions < 1) throw new RangeError(`maxExpansions must be a positive integer, got ${maxExpansions}`);

  const open = new MinHeap<Hex>();
  const bestCost = new Map<string, number>([[hexKey(start), 0]]);
  const cameFrom = new Map<string, Hex>();
  const closed = new Set<string>();
  open.push(start, distance(start, goal) * minStep);

  let expanded = 0;
  while (open.size > 0) {
    const current = open.pop()!;
    const currentKey = hexKey(current);
    // A hex can be queued several times as cheaper routes to it turn up; only the first pop counts.
    if (closed.has(currentKey)) continue;
    closed.add(currentKey);

    if (equals(current, goal)) return { path: rebuild(cameFrom, current), cost: bestCost.get(currentKey)!, expanded };
    if (++expanded > maxExpansions) return null;

    const g = bestCost.get(currentKey)!;
    for (const next of neighbors(current)) {
      const c = stepCost(cost, current, next);
      if (c === Infinity) continue;
      const nextKey = hexKey(next);
      const tentative = g + c;
      if (tentative < (bestCost.get(nextKey) ?? Infinity)) {
        bestCost.set(nextKey, tentative);
        cameFrom.set(nextKey, current);
        open.push(next, tentative + distance(next, goal) * minStep);
      }
    }
  }
  return null;
}

function rebuild(cameFrom: Map<string, Hex>, end: Hex): Hex[] {
  const path = [end];
  let key = hexKey(end);
  for (let prev = cameFrom.get(key); prev; prev = cameFrom.get(key)) {
    path.push(prev);
    key = hexKey(prev);
  }
  return path.reverse();
}

/**
 * Every hex reachable from `start` with total cost ≤ `budget`, and what it costs
 * to get there: the blue "you can move here" overlay of a tactics game.
 * Dijkstra's algorithm, stopped at the budget instead of at a goal.
 */
export function reachable(start: Hex, budget: number, cost: StepCost): Map<string, number> {
  if (!(budget >= 0) || !Number.isFinite(budget)) throw new RangeError(`movement budget must be finite and ≥ 0, got ${budget}`);
  const best = new Map<string, number>([[hexKey(start), 0]]);
  const done = new Set<string>();
  const open = new MinHeap<Hex>();
  open.push(start, 0);
  while (open.size > 0) {
    const current = open.pop()!;
    const key = hexKey(current);
    if (done.has(key)) continue;
    done.add(key);
    const g = best.get(key)!;
    for (const next of neighbors(current)) {
      const total = g + stepCost(cost, current, next);
      if (total > budget) continue;
      const nextKey = hexKey(next);
      if (total < (best.get(nextKey) ?? Infinity)) {
        best.set(nextKey, total);
        open.push(next, total);
      }
    }
  }
  return best;
}
