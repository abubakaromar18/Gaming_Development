/**
 * Fractional hexes, rounding, and line drawing.
 *
 * Pixel picking and line drawing both produce points *between* hex centres. Cube
 * rounding snaps such a point to the hex that contains it.
 */
import { distance, hex, type Hex } from "./hex";

export interface FractionalHex {
  readonly q: number;
  readonly r: number;
}

/**
 * Rounds a fractional hex to the hex containing it.
 *
 * Rounding q, r and s independently can break q + r + s = 0. The coordinate
 * that moved the most when rounded is the least trustworthy, so it is rebuilt
 * from the other two.
 */
export function cubeRound(f: FractionalHex): Hex {
  const fs = -f.q - f.r;
  let q = Math.round(f.q);
  let r = Math.round(f.r);
  const s = Math.round(fs);
  const dq = Math.abs(q - f.q);
  const dr = Math.abs(r - f.r);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return hex(q, r);
}

export const lerp = (a: FractionalHex, b: FractionalHex, t: number): FractionalHex => ({
  q: a.q + (b.q - a.q) * t,
  r: a.r + (b.r - a.r) * t,
});

/** Which way to break ties when a line runs exactly along the edge between two hexes. */
export type Nudge = 1 | -1;

const EPSILON = 1e-6;

/**
 * The hexes a straight line from `a` to `b` passes through, in order, both ends
 * included. There are always `distance(a, b) + 1` of them, each adjacent to the
 * previous.
 *
 * The line is sampled at N + 1 evenly spaced points and each is cube-rounded.
 * Where the line runs exactly along a hex edge, a sample sits on a tie and
 * rounding would pick a side arbitrarily. Nudging both endpoints by a tiny
 * cube offset makes the choice deterministic. `nudge = -1` picks the other side,
 * which field-of-view uses to avoid blocking a view that is only half covered.
 */
export function hexLine(a: Hex, b: Hex, nudge: Nudge = 1): Hex[] {
  const n = distance(a, b);
  if (n === 0) return [a];
  const e = EPSILON * nudge;
  const start: FractionalHex = { q: a.q + e, r: a.r + e };
  const end: FractionalHex = { q: b.q + e, r: b.r + e };
  const line: Hex[] = [];
  for (let i = 0; i <= n; i++) line.push(cubeRound(lerp(start, end, i / n)));
  return line;
}
