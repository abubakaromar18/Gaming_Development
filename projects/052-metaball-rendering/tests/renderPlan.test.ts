import { describe, expect, it } from "vitest";
import {
  FLOATS_PER_BALL,
  KERNELS,
  MAX_PER_PIXEL_BALLS,
  MAX_SPLAT_BALLS,
  PackingError,
  describeWarning,
  fitViewport,
  packBalls,
  planRender,
  screenToWorld,
  type Ball,
} from "../src/core";

const balls = (n: number, radius = 0.5): Ball[] =>
  Array.from({ length: n }, (_, i) => ({ x: i % 16, y: 4, radius, weight: 1, color: [1, 0.5, 0.25] }));
const vp = fitViewport({ width: 1600, height: 900 }, { width: 16, height: 9 });
const gpu = { floatTargets: true };
const weak = { floatTargets: false };

describe("planRender", () => {
  it("honours the requested mode when it can", () => {
    expect(planRender("per-pixel", balls(10), KERNELS.wyvill, vp, gpu)).toMatchObject({ mode: "per-pixel", ballCount: 10, warnings: [] });
    expect(planRender("splat", balls(10), KERNELS.wyvill, vp, gpu)).toMatchObject({ mode: "splat", ballCount: 10, warnings: [] });
  });

  it("switches to splat when the uniform array is too small", () => {
    const plan = planRender("per-pixel", balls(MAX_PER_PIXEL_BALLS + 1), KERNELS.wyvill, vp, gpu);
    expect(plan.mode).toBe("splat");
    expect(plan.ballCount).toBe(MAX_PER_PIXEL_BALLS + 1);
    expect(plan.warnings).toEqual([{ kind: "switched-to-splat", count: 65, limit: 64 }]);
  });

  it("falls back to per-pixel without float targets and drops the overflow", () => {
    const plan = planRender("splat", balls(100), KERNELS.wyvill, vp, weak);
    expect(plan.mode).toBe("per-pixel");
    expect(plan.ballCount).toBe(MAX_PER_PIXEL_BALLS);
    expect(plan.warnings.map((w) => w.kind)).toEqual(["no-float-targets", "balls-dropped"]);
  });

  it("caps the splat path too", () => {
    const plan = planRender("splat", balls(MAX_SPLAT_BALLS + 5), KERNELS.wyvill, vp, gpu);
    expect(plan.ballCount).toBe(MAX_SPLAT_BALLS);
    expect(plan.warnings[0]?.kind).toBe("balls-dropped");
  });

  it("estimates cost: per-pixel grows with pixels × balls, splat with ball area", () => {
    const few = planRender("per-pixel", balls(4), KERNELS.wyvill, vp, gpu);
    expect(few.perPixelEvals).toBe(1600 * 900 * 4);
    // Each Wyvill ball of radius 0.5 covers a 2·2·0.5·100 = 200 px square.
    expect(few.splatEvals).toBe(1600 * 900 + 4 * 200 * 200);
    const many = planRender("splat", balls(2000, 0.1), KERNELS.wyvill, vp, gpu);
    expect(many.splatEvals).toBeLessThan(many.perPixelEvals / 100);
  });

  it("explains every warning in words", () => {
    expect(describeWarning({ kind: "no-float-targets" })).toMatch(/EXT_color_buffer_float/);
    expect(describeWarning({ kind: "switched-to-splat", count: 80, limit: 64 })).toMatch(/80.*64/);
    expect(describeWarning({ kind: "balls-dropped", count: 5000, limit: 4096 })).toMatch(/5000/);
  });
});

describe("packBalls", () => {
  it("writes two vec4s per ball with the kernel's support radius", () => {
    const out = new Float32Array(2 * FLOATS_PER_BALL);
    const b: Ball[] = [{ x: 1, y: 2, radius: 0.5, weight: -1, color: [0.25, 0.5, 0.75] }];
    expect(packBalls(b, KERNELS.wyvill, out)).toBe(1);
    expect(Array.from(out.slice(0, 8))).toEqual([1, 2, 0.5, -1, 0.25, 0.5, 0.75, 1]);
  });

  it("refuses to overflow or to pack invalid balls", () => {
    expect(() => packBalls(balls(3), KERNELS.wyvill, new Float32Array(2 * FLOATS_PER_BALL))).toThrow(PackingError);
    const bad: Ball[] = [{ x: NaN, y: 0, radius: 1, weight: 1, color: [0, 0, 0] }];
    expect(() => packBalls(bad, KERNELS.wyvill, new Float32Array(FLOATS_PER_BALL))).toThrow(/index 0/);
  });
});

describe("fitViewport", () => {
  it("letterboxes to the world's aspect and centres", () => {
    expect(fitViewport({ width: 2000, height: 900 }, { width: 16, height: 9 })).toEqual({ x: 200, y: 0, width: 1600, height: 900, pixelsPerUnit: 100 });
    expect(fitViewport({ width: 1600, height: 1200 }, { width: 16, height: 9 })).toEqual({ x: 0, y: 150, width: 1600, height: 900, pixelsPerUnit: 100 });
  });

  it("maps device pixels back to world space", () => {
    const v = fitViewport({ width: 2000, height: 900 }, { width: 16, height: 9 });
    expect(screenToWorld(200, 0, v)).toEqual({ x: 0, y: 0 });
    expect(screenToWorld(1000, 450, v)).toEqual({ x: 8, y: 4.5 });
  });

  it("rejects empty sizes", () => {
    expect(() => fitViewport({ width: 0, height: 10 }, { width: 16, height: 9 })).toThrow(RangeError);
  });
});
