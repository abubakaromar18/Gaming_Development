import { describe, expect, it } from "vitest";
import { buildRibbon, buildSwoosh, constant, distance, fadeOut, stripIndices, vec, type RibbonStyle } from "../src/core";
import { pts, signedArea, vertex } from "./helpers";

const style: RibbonStyle = { width: 10, widthCurve: constant(1), alphaCurve: constant(1), miterLimit: 4 };

describe("stripIndices", () => {
  it("emits two triangles per quad with shared edges", () => {
    expect([...stripIndices(3)]).toEqual([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
    expect(stripIndices(1).length).toBe(0);
  });

  it("refuses strips that overflow 16-bit indices", () => {
    expect(() => stripIndices(40000)).toThrow(RangeError);
  });
});

describe("buildRibbon", () => {
  it("produces a vertex pair per point offset by half the width", () => {
    const mesh = buildRibbon(pts([[0, 0], [10, 0], [20, 0]]), style);
    expect(mesh.vertexCount).toBe(6);
    expect(mesh.indices.length).toBe(12);
    expect(vertex(mesh, 0)).toEqual(vec(0, 5));
    expect(vertex(mesh, 1)).toEqual(vec(0, -5));
    expect(distance(vertex(mesh, 2), vertex(mesh, 3))).toBeCloseTo(10);
  });

  it("winds every triangle the same way", () => {
    const mesh = buildRibbon(pts([[0, 0], [30, 5], [60, 30], [70, 70], [50, 100]]), style);
    const signs = new Set<number>();
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vertex(mesh, mesh.indices[t + k]!));
      signs.add(Math.sign(signedArea(a!, b!, c!)));
    }
    expect([...signs]).toHaveLength(1);
  });

  it("miters corners so the ribbon keeps its width through a 90° turn", () => {
    const mesh = buildRibbon(pts([[0, 0], [10, 0], [10, 10]]), style);
    // The corner vertices sit on the bisector at half-width × √2.
    expect(distance(vertex(mesh, 2), vec(10, 0))).toBeCloseTo(5 * Math.SQRT2);
    expect(distance(vertex(mesh, 3), vec(10, 0))).toBeCloseTo(5 * Math.SQRT2);
  });

  it("clamps the miter at hairpin turns", () => {
    const mesh = buildRibbon(pts([[0, 0], [100, 0], [0, 1]]), { ...style, miterLimit: 2 });
    expect(distance(vertex(mesh, 2), vec(100, 0))).toBeLessThanOrEqual(5 * 2 + 1e-4);
    expect([...mesh.positions].every(Number.isFinite)).toBe(true);
  });

  it("shapes width and alpha from each point's life", () => {
    const points = [
      { value: vec(0, 0), life: 1 },
      { value: vec(10, 0), life: 0.5 },
      { value: vec(20, 0), life: 0 },
    ];
    const mesh = buildRibbon(points, { ...style, widthCurve: fadeOut(1), alphaCurve: fadeOut(2) });
    expect(distance(vertex(mesh, 0), vertex(mesh, 1))).toBeCloseTo(0);
    expect(distance(vertex(mesh, 2), vertex(mesh, 3))).toBeCloseTo(5);
    expect(distance(vertex(mesh, 4), vertex(mesh, 5))).toBeCloseTo(10);
    expect([...mesh.alphas]).toEqual([0, 0, 0.25, 0.25, 1, 1]);
  });

  it("maps u along arc length from tail (0) to head (1)", () => {
    const mesh = buildRibbon(pts([[0, 0], [10, 0], [40, 0]]), style);
    expect([mesh.us[0], mesh.us[2], mesh.us[4]]).toEqual([0, 0.25, 1]);
  });

  it("drops duplicate points and returns an empty mesh for fewer than two distinct points", () => {
    const mesh = buildRibbon(pts([[0, 0], [0, 0], [10, 0], [10, 0]]), style);
    expect(mesh.vertexCount).toBe(4);
    expect([...mesh.positions].every(Number.isFinite)).toBe(true);
    expect(buildRibbon(pts([[5, 5], [5, 5]]), style).vertexCount).toBe(0);
    expect(buildRibbon([], style).indices.length).toBe(0);
  });

  it("validates the style", () => {
    expect(() => buildRibbon(pts([[0, 0], [1, 0]]), { ...style, width: -1 })).toThrow(RangeError);
    expect(() => buildRibbon(pts([[0, 0], [1, 0]]), { ...style, miterLimit: 0.5 })).toThrow(RangeError);
  });
});

describe("buildSwoosh", () => {
  it("uses the swept edge endpoints directly as the strip's two sides", () => {
    const edges = [0, 1, 2].map((i) => ({ value: { a: vec(i, 10), b: vec(i * 2, 100) }, life: 1 - i / 2 }));
    const mesh = buildSwoosh(edges, fadeOut(1));
    expect(mesh.vertexCount).toBe(6);
    expect(vertex(mesh, 2)).toEqual(vec(1, 10));
    expect(vertex(mesh, 5)).toEqual(vec(4, 100));
    expect([...mesh.alphas]).toEqual([0, 0, 0.5, 0.5, 1, 1]);
    expect(buildSwoosh(edges.slice(0, 1), fadeOut(1)).vertexCount).toBe(0);
  });
});
