/**
 * Hex ↔ pixel conversion.
 *
 * Going from axial to screen space is a 2×2 matrix (the forward matrix `f`),
 * scaled by the hex size and shifted by the origin. Going back is the inverse
 * matrix `b`, which gives a fractional hex that `cubeRound` snaps to a tile. The
 * same code serves pointy-top and flat-top grids; only the matrices differ.
 */
import { cubeRound, type FractionalHex } from "./fractional";
import type { Hex } from "./hex";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Orientation {
  readonly name: OrientationName;
  /** Forward matrix: axial → unit-size pixel offset. */
  readonly f: readonly [number, number, number, number];
  /** Inverse of `f`: unit-size pixel offset → fractional axial. */
  readonly b: readonly [number, number, number, number];
  /** Angle of corner 0, in sixths of a turn. */
  readonly startAngle: number;
}

export type OrientationName = "pointy" | "flat";

const SQRT3 = Math.sqrt(3);

export const ORIENTATIONS: Readonly<Record<OrientationName, Orientation>> = {
  pointy: {
    name: "pointy",
    f: [SQRT3, SQRT3 / 2, 0, 3 / 2],
    b: [SQRT3 / 3, -1 / 3, 0, 2 / 3],
    startAngle: 0.5,
  },
  flat: {
    name: "flat",
    f: [3 / 2, 0, SQRT3 / 2, SQRT3],
    b: [2 / 3, 0, -1 / 3, SQRT3 / 3],
    startAngle: 0,
  },
};

/**
 * Where and how big the grid is drawn. `size` is the centre-to-corner radius;
 * separate x and y values let a grid be squashed for a faux-3D look.
 */
export interface Layout {
  readonly orientation: Orientation;
  readonly size: Point;
  readonly origin: Point;
}

export function createLayout(orientation: OrientationName, size: number | Point, origin: Point = { x: 0, y: 0 }): Layout {
  const s = typeof size === "number" ? { x: size, y: size } : size;
  if (!(s.x > 0 && s.y > 0) || !Number.isFinite(s.x) || !Number.isFinite(s.y)) {
    throw new RangeError(`hex size must be positive and finite, got (${s.x}, ${s.y})`);
  }
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) throw new RangeError("layout origin must be finite");
  return { orientation: ORIENTATIONS[orientation], size: s, origin };
}

/** Centre of a hex (or fractional hex) on screen. */
export function hexToPixel(layout: Layout, h: FractionalHex): Point {
  const [f0, f1, f2, f3] = layout.orientation.f;
  return {
    x: (f0 * h.q + f1 * h.r) * layout.size.x + layout.origin.x,
    y: (f2 * h.q + f3 * h.r) * layout.size.y + layout.origin.y,
  };
}

/** The exact fractional hex under a screen point. */
export function pixelToFractional(layout: Layout, p: Point): FractionalHex {
  const [b0, b1, b2, b3] = layout.orientation.b;
  const x = (p.x - layout.origin.x) / layout.size.x;
  const y = (p.y - layout.origin.y) / layout.size.y;
  return { q: b0 * x + b1 * y, r: b2 * x + b3 * y };
}

/** The hex under a screen point: mouse picking. */
export const pixelToHex = (layout: Layout, p: Point): Hex => cubeRound(pixelToFractional(layout, p));

/** Offset from a hex centre to corner `i` (0..5). */
export function cornerOffset(layout: Layout, i: number): Point {
  const angle = (2 * Math.PI * (layout.orientation.startAngle + i)) / 6;
  return { x: layout.size.x * Math.cos(angle), y: layout.size.y * Math.sin(angle) };
}

/** The six corners of a hex in screen space, ready to fill as a polygon. */
export function polygonCorners(layout: Layout, h: Hex): Point[] {
  const c = hexToPixel(layout, h);
  const out: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const o = cornerOffset(layout, i);
    out.push({ x: c.x + o.x, y: c.y + o.y });
  }
  return out;
}

export interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Screen-space bounding box of a set of hexes, corners included. */
export function boundsOf(layout: Layout, hexes: Iterable<Hex>): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const h of hexes) {
    for (const p of polygonCorners(layout, h)) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (minX === Infinity) throw new RangeError("boundsOf needs at least one hex");
  return { minX, minY, maxX, maxY };
}

/**
 * A layout that fits `hexes` centred inside a `width × height` viewport, with
 * `padding` pixels kept clear on every side. The demo uses it so any map shape,
 * in either orientation, fills the canvas.
 */
export function fitLayout(orientation: OrientationName, hexes: readonly Hex[], width: number, height: number, padding = 0): Layout {
  const unit = boundsOf(createLayout(orientation, 1), hexes);
  const availW = width - 2 * padding;
  const availH = height - 2 * padding;
  if (!(availW > 0 && availH > 0)) throw new RangeError("viewport is smaller than its padding");
  const size = Math.min(availW / (unit.maxX - unit.minX), availH / (unit.maxY - unit.minY));
  const origin = {
    x: width / 2 - ((unit.minX + unit.maxX) / 2) * size,
    y: height / 2 - ((unit.minY + unit.maxY) / 2) * size,
  };
  return createLayout(orientation, size, origin);
}
