import type { ScalarGrid } from "./field";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Contour {
  /** Closed loop; the last point connects back to the first. */
  readonly points: readonly Point[];
  /** Unsigned area enclosed by this loop alone. */
  readonly area: number;
  /** How many other loops contain this one: even = outer edge of a blob, odd = edge of a hole. */
  readonly depth: number;
}

/**
 * Marching squares: turns a sampled field into the polylines where it crosses
 * `threshold`. Games use this for the things the GPU image can't give the CPU
 * back cheaply: collision outlines for blob physics, counting how many
 * separate blobs exist, outlines for UI, or paths for particle emitters.
 *
 * Each grid cell is classified by which of its four corners are inside
 * (value ≥ threshold); the surface crosses every edge whose corners disagree,
 * at a point found by linear interpolation. The grid is padded with a virtual
 * ring of "outside" nodes, so a blob touching the border is still closed, and
 * every crossing is shared by exactly two cells: the segments always link
 * into closed loops.
 */
export function extractContours(grid: ScalarGrid, threshold: number): Contour[] {
  const { cols, rows, originX, originY, cell, values } = grid;
  // Padded node coordinates I ∈ [0, cols + 1], J ∈ [0, rows + 1]; real node = (I − 1, J − 1).
  const W = cols + 2;
  const isReal = (I: number, J: number) => I >= 1 && I <= cols && J >= 1 && J <= rows;
  const valueAt = (I: number, J: number) => (isReal(I, J) ? values[(J - 1) * cols + (I - 1)]! : -Infinity);
  const nodeX = (I: number) => originX + (Math.min(Math.max(I, 1), cols) - 1) * cell;
  const nodeY = (J: number) => originY + (Math.min(Math.max(J, 1), rows) - 1) * cell;

  // Edge ids: horizontal edge (I,J)–(I+1,J) is even, vertical (I,J)–(I,J+1) is odd.
  const hEdge = (I: number, J: number) => (J * W + I) * 2;
  const vEdge = (I: number, J: number) => (J * W + I) * 2 + 1;

  /**
   * Where the surface crosses the edge between nodes a and b. A padding node
   * has no position of its own, so the crossing sits on the real node.
   */
  const crossing = (aI: number, aJ: number, bI: number, bJ: number): Point => {
    const va = valueAt(aI, aJ);
    const vb = valueAt(bI, bJ);
    const t = Number.isFinite(va) && Number.isFinite(vb) ? (threshold - va) / (vb - va) : isReal(aI, aJ) ? 0 : 1;
    return {
      x: nodeX(aI) + (nodeX(bI) - nodeX(aI)) * t,
      y: nodeY(aJ) + (nodeY(bJ) - nodeY(aJ)) * t,
    };
  };

  const points = new Map<number, Point>();
  const links = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    let la = links.get(a);
    if (!la) links.set(a, (la = []));
    la.push(b);
    let lb = links.get(b);
    if (!lb) links.set(b, (lb = []));
    lb.push(a);
  };

  for (let J = 0; J <= rows; J++) {
    for (let I = 0; I <= cols; I++) {
      const tl = valueAt(I, J);
      const tr = valueAt(I + 1, J);
      const br = valueAt(I + 1, J + 1);
      const bl = valueAt(I, J + 1);
      const inTl = tl >= threshold;
      const inTr = tr >= threshold;
      const inBr = br >= threshold;
      const inBl = bl >= threshold;
      if (inTl === inTr && inTr === inBr && inBr === inBl) continue;

      const top = hEdge(I, J);
      const bottom = hEdge(I, J + 1);
      const left = vEdge(I, J);
      const right = vEdge(I + 1, J);
      if (inTl !== inTr && !points.has(top)) points.set(top, crossing(I, J, I + 1, J));
      if (inBl !== inBr && !points.has(bottom)) points.set(bottom, crossing(I, J + 1, I + 1, J + 1));
      if (inTl !== inBl && !points.has(left)) points.set(left, crossing(I, J, I, J + 1));
      if (inTr !== inBr && !points.has(right)) points.set(right, crossing(I + 1, J, I + 1, J + 1));

      const crossings = [inTl !== inTr && top, inTr !== inBr && right, inBl !== inBr && bottom, inTl !== inBl && left].filter(
        (e): e is number => e !== false,
      );
      if (crossings.length === 2) {
        link(crossings[0]!, crossings[1]!);
        continue;
      }
      // Saddle: two diagonal corners inside. The cell centre (mean of the
      // corners) decides whether the inside corners join through the middle
      // (cut off the outside corners) or stay apart (cut off the inside ones).
      const finite = [tl, tr, br, bl].map((v) => (Number.isFinite(v) ? v : threshold - 1));
      const centreInside = (finite[0]! + finite[1]! + finite[2]! + finite[3]!) / 4 >= threshold;
      const cutTlBr = inTl === !centreInside; // the tl/br pair is the one being cut off
      if (cutTlBr) {
        link(left, top);
        link(right, bottom);
      } else {
        link(top, right);
        link(bottom, left);
      }
    }
  }

  const loops: Point[][] = [];
  const visited = new Set<number>();
  for (const start of links.keys()) {
    if (visited.has(start)) continue;
    const loop: Point[] = [];
    let prev = -1;
    let cur = start;
    for (;;) {
      visited.add(cur);
      loop.push(points.get(cur)!);
      const next = links.get(cur)!;
      if (next.length !== 2) throw new Error(`marching squares invariant broken: edge ${cur} has ${next.length} links`);
      const step = next[0] !== prev ? next[0]! : next[1]!;
      prev = cur;
      cur = step;
      if (cur === start) break;
    }
    loops.push(loop);
  }

  return loops.map((loop, i) => ({
    points: loop,
    area: Math.abs(signedArea(loop)),
    depth: loops.reduce((n, other, k) => (k !== i && containsPoint(other, loop[0]!) ? n + 1 : n), 0),
  }));
}

/** Shoelace formula. */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += (points[j]!.x + points[i]!.x) * (points[j]!.y - points[i]!.y);
  }
  return sum / 2;
}

/** Even-odd ray cast. */
export function containsPoint(polygon: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Number of separate blobs: loops that are not the rim of a hole. */
export function countBlobs(contours: readonly Contour[]): number {
  return contours.filter((c) => c.depth % 2 === 0).length;
}

/** Area inside the surface: blob areas minus hole areas. */
export function enclosedArea(contours: readonly Contour[]): number {
  return contours.reduce((sum, c) => sum + (c.depth % 2 === 0 ? c.area : -c.area), 0);
}
