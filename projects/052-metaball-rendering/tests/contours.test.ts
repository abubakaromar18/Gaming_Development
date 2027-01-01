import { describe, expect, it } from "vitest";
import {
  KERNELS,
  containsPoint,
  countBlobs,
  enclosedArea,
  extractContours,
  sampleGrid,
  signedArea,
  type Ball,
  type ScalarGrid,
} from "../src/core";

const ball = (x: number, y: number, radius = 1, weight = 1): Ball => ({ x, y, radius, weight, color: [1, 1, 1] });
const region = { x: 0, y: 0, width: 10, height: 6 };
const contoursOf = (balls: Ball[], cell = 0.05) => extractContours(sampleGrid(balls, KERNELS.wyvill, region, cell), 1);
const grid = (cols: number, rows: number, values: number[]): ScalarGrid => ({ cols, rows, originX: 0, originY: 0, cell: 1, values: Float32Array.from(values) });

describe("extractContours", () => {
  it("traces a lone ball as a circle of its radius", () => {
    const [c, ...rest] = contoursOf([ball(5, 3, 1.5)]);
    expect(rest).toHaveLength(0);
    expect(c!.area).toBeCloseTo(Math.PI * 1.5 * 1.5, 1);
    for (const p of c!.points) expect(Math.hypot(p.x - 5, p.y - 3)).toBeCloseTo(1.5, 2);
  });

  it("counts two distant balls as two blobs and close ones as one", () => {
    expect(countBlobs(contoursOf([ball(2, 3), ball(7, 3)]))).toBe(2);
    expect(countBlobs(contoursOf([ball(4, 3), ball(5.9, 3)]))).toBe(1);
  });

  it("finds the hole an anti-ball carves and nests it inside its blob", () => {
    const contours = contoursOf([ball(5, 3, 2.5), ball(5, 3, 0.8, -3)]);
    expect(contours).toHaveLength(2);
    const [outer, hole] = [...contours].sort((a, b) => a.depth - b.depth);
    expect(outer!.depth).toBe(0);
    expect(hole!.depth).toBe(1);
    expect(countBlobs(contours)).toBe(1);
    expect(enclosedArea(contours)).toBeCloseTo(outer!.area - hole!.area, 10);
  });

  it("closes blobs that run off the edge of the grid", () => {
    const contours = contoursOf([ball(0, 0, 1.2)]);
    expect(contours).toHaveLength(1);
    // A quarter disc clipped to the grid.
    expect(contours[0]!.area).toBeCloseTo((Math.PI * 1.2 * 1.2) / 4, 1);
  });

  it("returns nothing for an empty field and the border for a full one", () => {
    expect(extractContours(grid(3, 3, Array(9).fill(0)), 0.5)).toEqual([]);
    const full = extractContours(grid(3, 3, Array(9).fill(1)), 0.5);
    expect(full).toHaveLength(1);
    expect(full[0]!.area).toBeCloseTo(4, 10);
  });

  it("resolves saddle cells with the cell-centre average", () => {
    // Diagonal corners inside. Centre mean 0.5 ≥ 0.5: they join into one shape.
    expect(countBlobs(extractContours(grid(2, 2, [1, 0, 0, 1]), 0.5))).toBe(1);
    // Centre mean 0.3 < 0.5: two separate corners.
    expect(countBlobs(extractContours(grid(2, 2, [0.6, 0, 0, 0.6]), 0.5))).toBe(2);
  });

  it("interpolates the crossing linearly along each edge", () => {
    const [c] = extractContours(grid(2, 1, [1, 0]), 0.25);
    expect(c!.points.some((p) => Math.abs(p.x - 0.75) < 1e-9)).toBe(true);
  });
});

describe("polygon helpers", () => {
  const square = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];

  it("computes signed area by winding", () => {
    expect(Math.abs(signedArea(square))).toBe(4);
    expect(signedArea([...square].reverse())).toBe(-signedArea(square));
  });

  it("tests containment", () => {
    expect(containsPoint(square, { x: 1, y: 1 })).toBe(true);
    expect(containsPoint(square, { x: 3, y: 1 })).toBe(false);
  });
});
