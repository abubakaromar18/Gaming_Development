import { describe, expect, it } from "vitest";
import { catmullRom, EDGE_SPLINE, smoothPath, vec, VEC_SPLINE } from "../src/core";
import { pts } from "./helpers";

describe("catmullRom", () => {
  it("passes through the inner control points", () => {
    const [p0, p1, p2, p3] = [vec(0, 0), vec(10, 5), vec(20, -5), vec(30, 0)];
    expect(catmullRom(p0, p1, p2, p3, 0)).toEqual(p1);
    expect(catmullRom(p0, p1, p2, p3, 1).x).toBeCloseTo(p2.x);
    expect(catmullRom(p0, p1, p2, p3, 1).y).toBeCloseTo(p2.y);
  });
});

describe("smoothPath", () => {
  it("inserts subdivisions - 1 points per span and keeps every original sample", () => {
    const input = pts([[0, 0], [10, 10], [20, 0], [30, 10]]);
    const out = smoothPath(input, 4, VEC_SPLINE);
    expect(out).toHaveLength(3 * 4 + 1);
    [0, 4, 8, 12].forEach((k, i) => expect(out[k]).toBe(input[i]));
  });

  it("keeps collinear, evenly spaced samples on the line", () => {
    const out = smoothPath(pts([[0, 0], [10, 0], [20, 0], [30, 0]]), 5, VEC_SPLINE);
    out.forEach((p) => expect(p.value.y).toBeCloseTo(0));
    expect(out[2]!.value.x).toBeCloseTo(4);
  });

  it("interpolates life linearly between samples", () => {
    const input = [
      { value: vec(0, 0), life: 1 },
      { value: vec(10, 0), life: 0.5 },
      { value: vec(20, 0), life: 0 },
    ];
    expect(smoothPath(input, 2, VEC_SPLINE).map((p) => p.life)).toEqual([1, 0.75, 0.5, 0.25, 0]);
  });

  it("returns short or unsubdivided paths unchanged and validates subdivisions", () => {
    const two = pts([[0, 0], [5, 5]]);
    expect(smoothPath(two, 4, VEC_SPLINE)).toEqual(two);
    expect(() => smoothPath(two, 0, VEC_SPLINE)).toThrow(RangeError);
  });

  it("smooths both sides of a swept edge with matched parameters", () => {
    const edge = (x: number) => ({ a: vec(x, 0), b: vec(x, 50) });
    const out = smoothPath([0, 10, 20].map((x) => ({ value: edge(x), life: 0 })), 2, EDGE_SPLINE);
    expect(out[1]!.value.a.x).toBeCloseTo(5);
    expect(out[1]!.value.b).toEqual(vec(out[1]!.value.a.x, 50));
  });
});
