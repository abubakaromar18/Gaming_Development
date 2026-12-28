/**
 * Sparse storage for per-hex data, plus the standard map shapes.
 *
 * A hash map keyed by `hexKey` handles any shape (holes, islands, infinite
 * worlds that grow) with one code path. The cost is a string per lookup; see the
 * README for the dense-array alternative.
 */
import { hex, hexKey, parseHexKey, type Hex } from "./hex";
import { offsetToHex, type OffsetKind } from "./offset";
import { range } from "./rings";

export class HexMap<T> {
  readonly #cells = new Map<string, T>();

  static fromHexes<T>(hexes: Iterable<Hex>, init: (h: Hex) => T): HexMap<T> {
    const map = new HexMap<T>();
    for (const h of hexes) map.set(h, init(h));
    return map;
  }

  get size(): number {
    return this.#cells.size;
  }

  has(h: Hex): boolean {
    return this.#cells.has(hexKey(h));
  }

  get(h: Hex): T | undefined {
    return this.#cells.get(hexKey(h));
  }

  /** Like `get`, but a missing hex is a bug in the caller rather than a normal case. */
  require(h: Hex): T {
    const key = hexKey(h);
    if (!this.#cells.has(key)) throw new RangeError(`hex ${key} is not on this map`);
    return this.#cells.get(key) as T;
  }

  set(h: Hex, value: T): this {
    this.#cells.set(hexKey(h), value);
    return this;
  }

  delete(h: Hex): boolean {
    return this.#cells.delete(hexKey(h));
  }

  *hexes(): IterableIterator<Hex> {
    for (const key of this.#cells.keys()) yield parseHexKey(key);
  }

  *entries(): IterableIterator<[Hex, T]> {
    for (const [key, value] of this.#cells) yield [parseHexKey(key), value];
  }

  /** A new map with every value transformed; the hexes stay the same. */
  map<U>(fn: (value: T, h: Hex) => U): HexMap<U> {
    const out = new HexMap<U>();
    for (const [h, v] of this.entries()) out.set(h, fn(v, h));
    return out;
  }
}

/** A big hexagon: the classic board for Hexxagon, Catan-style maps, and arenas. */
export const hexagonShape = (radius: number): Hex[] => range(hex(0, 0), radius);

/** A rhombus in axial space: q in [0, w), r in [0, h). Easy to store densely. */
export function parallelogramShape(width: number, height: number): Hex[] {
  checkDims(width, height);
  const out: Hex[] = [];
  for (let q = 0; q < width; q++) for (let r = 0; r < height; r++) out.push(hex(q, r));
  return out;
}

/** A triangle with `size` hexes along each side. */
export function triangleShape(size: number): Hex[] {
  checkDims(size, size);
  const out: Hex[] = [];
  for (let q = 0; q < size; q++) for (let r = 0; r < size - q; r++) out.push(hex(q, r));
  return out;
}

/** A screen-shaped rectangle: offset (col, row) in [0, w) × [0, h), converted to axial. */
export function rectangleShape(width: number, height: number, kind: OffsetKind = "odd-r"): Hex[] {
  checkDims(width, height);
  const out: Hex[] = [];
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) out.push(offsetToHex({ col, row }, kind));
  return out;
}

function checkDims(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`shape dimensions must be positive integers, got ${width}×${height}`);
  }
}
