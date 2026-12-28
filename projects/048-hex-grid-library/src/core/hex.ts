/**
 * Axial hex coordinates with cube-coordinate math.
 *
 * A hex is stored as two integers (q, r). The third cube coordinate is implied:
 * s = -q - r, so every hex lies on the plane q + r + s = 0. Storing two numbers
 * keeps keys and memory small. Thinking in three makes the algorithms symmetric:
 * distance, rotation and rounding treat q, r and s the same way.
 */
export interface Hex {
  readonly q: number;
  readonly r: number;
}

/** Turns -0 into 0 so that equal hexes always produce equal keys and pass `toEqual`. */
const clean = (n: number): number => (n === 0 ? 0 : n);

/** Creates a hex from axial coordinates. Both must be integers. */
export function hex(q: number, r: number): Hex {
  if (!Number.isInteger(q) || !Number.isInteger(r)) {
    throw new RangeError(`hex coordinates must be integers, got (${q}, ${r})`);
  }
  return { q: clean(q), r: clean(r) };
}

/** Creates a hex from cube coordinates, checking the q + r + s = 0 constraint. */
export function fromCube(q: number, r: number, s: number): Hex {
  if (q + r + s !== 0) throw new RangeError(`cube coordinates must sum to 0, got (${q}, ${r}, ${s})`);
  return hex(q, r);
}

/** The implied third cube coordinate. */
export const sOf = (h: Hex): number => clean(-h.q - h.r);

export const ORIGIN: Hex = hex(0, 0);

/**
 * The six neighbour offsets, counter-clockwise starting east on a pointy-top grid
 * (or south-east on a flat-top grid; direction indices don't depend on layout).
 */
export const DIRECTIONS: readonly Hex[] = [hex(1, 0), hex(1, -1), hex(0, -1), hex(-1, 0), hex(-1, 1), hex(0, 1)];

/** The six diagonal offsets: the hexes two steps away that touch two of our neighbours. */
export const DIAGONALS: readonly Hex[] = [hex(2, -1), hex(1, -2), hex(-1, -1), hex(-2, 1), hex(-1, 2), hex(1, 1)];

export const add = (a: Hex, b: Hex): Hex => hex(a.q + b.q, a.r + b.r);
export const subtract = (a: Hex, b: Hex): Hex => hex(a.q - b.q, a.r - b.r);
export const scale = (h: Hex, k: number): Hex => hex(h.q * k, h.r * k);
export const equals = (a: Hex, b: Hex): boolean => a.q === b.q && a.r === b.r;

/** Normalises a direction index into 0..5, so callers can step with `dir + 1` or `dir - 1` freely. */
export const wrapDirection = (dir: number): number => {
  if (!Number.isInteger(dir)) throw new RangeError(`direction must be an integer, got ${dir}`);
  return ((dir % 6) + 6) % 6;
};

export const direction = (dir: number): Hex => DIRECTIONS[wrapDirection(dir)]!;
export const neighbor = (h: Hex, dir: number): Hex => add(h, direction(dir));
export const diagonalNeighbor = (h: Hex, dir: number): Hex => add(h, DIAGONALS[wrapDirection(dir)]!);
export const neighbors = (h: Hex): Hex[] => DIRECTIONS.map((d) => add(h, d));

/**
 * Distance from the origin. In cube space a hex step changes two coordinates by
 * one each, so the step count is the largest absolute coordinate, which equals
 * half the sum of the absolute coordinates.
 */
export const length = (h: Hex): number => (Math.abs(h.q) + Math.abs(h.r) + Math.abs(sOf(h))) / 2;
export const distance = (a: Hex, b: Hex): number => length(subtract(a, b));

/** Rotates 60° clockwise around the origin: cube (q, r, s) → (-r, -s, -q). */
export const rotateRight = (h: Hex): Hex => hex(-h.r, -sOf(h));
/** Rotates 60° counter-clockwise around the origin: cube (q, r, s) → (-s, -q, -r). */
export const rotateLeft = (h: Hex): Hex => hex(-sOf(h), -h.q);

/** Rotates around `center` by `steps` sixths of a turn (positive is clockwise). */
export function rotateAround(h: Hex, center: Hex, steps: number): Hex {
  let v = subtract(h, center);
  const turns = wrapDirection(steps);
  for (let i = 0; i < turns; i++) v = rotateRight(v);
  return add(center, v);
}

/** Mirrors across the axis through the origin where the named coordinate is fixed. */
export function reflect(h: Hex, axis: "q" | "r" | "s"): Hex {
  const s = sOf(h);
  switch (axis) {
    case "q":
      return hex(h.q, s);
    case "r":
      return hex(s, h.r);
    case "s":
      return hex(h.r, h.q);
  }
}

/** A compact, stable string key for maps and sets. */
export const hexKey = (h: Hex): string => `${h.q},${h.r}`;

/** Inverse of {@link hexKey}. */
export function parseHexKey(key: string): Hex {
  const match = /^(-?\d+),(-?\d+)$/.exec(key);
  if (!match) throw new RangeError(`not a hex key: "${key}"`);
  return hex(Number(match[1]), Number(match[2]));
}
