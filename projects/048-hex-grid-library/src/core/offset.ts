/**
 * Offset and doubled coordinates.
 *
 * Offset coordinates (col, row) store a hex map in a plain 2D array, which is how
 * most tile editors and save files think. Every other row (or column) is shoved
 * half a hex over. They're convenient for storage and terrible for math, so the
 * library converts to axial at the boundary and does everything else there.
 *
 * Parity uses `n & 1`, which is 1 for odd negatives too (two's complement), so
 * the formulas hold on both sides of zero.
 */
import { hex, type Hex } from "./hex";

export interface OffsetCoord {
  readonly col: number;
  readonly row: number;
}

/**
 * - `odd-r` / `even-r`: pointy-top hexes, odd/even rows shoved right.
 * - `odd-q` / `even-q`: flat-top hexes, odd/even columns shoved down.
 */
export type OffsetKind = "odd-r" | "even-r" | "odd-q" | "even-q";

export const OFFSET_KINDS: readonly OffsetKind[] = ["odd-r", "even-r", "odd-q", "even-q"];

const checkOffset = (o: OffsetCoord): void => {
  if (!Number.isInteger(o.col) || !Number.isInteger(o.row)) {
    throw new RangeError(`offset coordinates must be integers, got (${o.col}, ${o.row})`);
  }
};

export function offsetToHex(o: OffsetCoord, kind: OffsetKind): Hex {
  checkOffset(o);
  const { col, row } = o;
  switch (kind) {
    case "odd-r":
      return hex(col - (row - (row & 1)) / 2, row);
    case "even-r":
      return hex(col - (row + (row & 1)) / 2, row);
    case "odd-q":
      return hex(col, row - (col - (col & 1)) / 2);
    case "even-q":
      return hex(col, row - (col + (col & 1)) / 2);
  }
}

export function hexToOffset(h: Hex, kind: OffsetKind): OffsetCoord {
  const { q, r } = h;
  const clean = (n: number): number => (n === 0 ? 0 : n);
  switch (kind) {
    case "odd-r":
      return { col: clean(q + (r - (r & 1)) / 2), row: r };
    case "even-r":
      return { col: clean(q + (r + (r & 1)) / 2), row: r };
    case "odd-q":
      return { col: q, row: clean(r + (q - (q & 1)) / 2) };
    case "even-q":
      return { col: q, row: clean(r + (q + (q & 1)) / 2) };
  }
}

/**
 * Doubled coordinates: like offset, but the shoved axis counts in half-hex steps,
 * so col + row is always even. There's no parity branch, which makes them a good
 * middle ground when a 2D-array-like layout is needed alongside simple math.
 * `width` suits pointy-top grids and `height` suits flat-top grids.
 */
export type DoubledKind = "width" | "height";

export function doubledToHex(o: OffsetCoord, kind: DoubledKind): Hex {
  checkOffset(o);
  if ((o.col + o.row) % 2 !== 0) throw new RangeError(`doubled coordinates need an even col + row, got (${o.col}, ${o.row})`);
  return kind === "width" ? hex((o.col - o.row) / 2, o.row) : hex(o.col, (o.row - o.col) / 2);
}

export function hexToDoubled(h: Hex, kind: DoubledKind): OffsetCoord {
  return kind === "width" ? { col: 2 * h.q + h.r, row: h.r } : { col: h.q, row: 2 * h.r + h.q };
}
