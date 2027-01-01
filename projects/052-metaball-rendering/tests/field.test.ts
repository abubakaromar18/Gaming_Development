import { describe, expect, it } from "vitest";
import { KERNELS, KERNEL_NAMES, TRUNCATION, sampleField, sampleGrid, type Ball } from "../src/core";

const red = [1, 0, 0] as const;
const blue = [0, 0, 1] as const;
const ball = (x: number, y: number, radius = 1, weight = 1, color: readonly [number, number, number] = red): Ball => ({ x, y, radius, weight, color });

describe("sampleField", () => {
  it.each(KERNEL_NAMES)("%s: two balls bridge when close and separate when far", (name) => {
    const k = KERNELS[name];
    const near = sampleField([ball(0, 0), ball(2.2, 0)], k, 1.1, 0);
    expect(near.value).toBeGreaterThan(1);
    const far = sampleField([ball(0, 0), ball(6, 0)], k, 3, 0);
    expect(far.value).toBeLessThan(1);
  });

  it.each(KERNEL_NAMES)("%s: gradient matches finite differences", (name) => {
    const k = KERNELS[name];
    const balls = [ball(0, 0), ball(1.5, 0.4, 0.7), ball(-0.6, 1.1, 0.8, -0.5)];
    const h = 1e-5;
    for (const [x, y] of [[0.7, 0.3], [-0.2, 0.9], [1.2, -0.6]] as const) {
      const s = sampleField(balls, k, x, y);
      const dx = (sampleField(balls, k, x + h, y).value - sampleField(balls, k, x - h, y).value) / (2 * h);
      const dy = (sampleField(balls, k, x, y + h).value - sampleField(balls, k, x, y - h).value) / (2 * h);
      expect(s.gx).toBeCloseTo(dx, 4);
      expect(s.gy).toBeCloseTo(dy, 4);
    }
  });

  it("gradient points toward the ball centre (uphill)", () => {
    const s = sampleField([ball(0, 0)], KERNELS.wyvill, 0.8, 0);
    expect(s.gx).toBeLessThan(0);
    expect(s.gy).toBeCloseTo(0, 12);
  });

  it("blends colours by contribution and ignores anti-balls", () => {
    const mid = sampleField([ball(0, 0, 1, 1, red), ball(2, 0, 1, 1, blue)], KERNELS.wyvill, 1, 0);
    expect(mid.color[0]).toBeCloseTo(0.5, 12);
    expect(mid.color[2]).toBeCloseTo(0.5, 12);
    const withCutter = sampleField([ball(0, 0, 1, 1, red), ball(0.2, 0, 1, -2, blue)], KERNELS.wyvill, 0.5, 0);
    expect(withCutter.color[0]).toBeCloseTo(1, 12);
    expect(withCutter.color[2]).toBe(0);
    expect(withCutter.value).toBeLessThan(0);
  });

  it("is zero and colourless far from every ball", () => {
    const s = sampleField([ball(0, 0)], KERNELS.gaussian, 50, 50);
    expect(s).toEqual({ value: 0, gx: 0, gy: 0, color: [0, 0, 0] });
  });
});

describe("sampleGrid (scatter) agrees with sampleField (gather)", () => {
  const balls = [ball(2, 2, 0.9), ball(3.1, 2.4, 0.6), ball(5, 4, 1.2), ball(4, 1, 0.5, -1)];
  const region = { x: 0, y: 0, width: 8, height: 6 };

  it.each(KERNEL_NAMES)("%s", (name) => {
    const k = KERNELS[name];
    const grid = sampleGrid(balls, k, region, 0.25);
    expect(grid.cols).toBe(33);
    expect(grid.rows).toBe(25);
    for (let j = 0; j < grid.rows; j += 3) {
      for (let i = 0; i < grid.cols; i += 3) {
        const expected = sampleField(balls, k, i * 0.25, j * 0.25).value;
        expect(grid.values[j * grid.cols + i]).toBeCloseTo(expected, 5);
      }
    }
  });

  it("drops only tails below the truncation level", () => {
    const k = KERNELS["inverse-square"];
    const grid = sampleGrid([ball(0, 0)], k, { x: 0, y: 0, width: 20, height: 1 }, 1);
    const beyond = grid.values[9]!;
    expect(beyond).toBe(0);
    expect(k.value(81, 1)).toBeLessThan(TRUNCATION);
  });

  it("rejects bad cells and regions", () => {
    expect(() => sampleGrid(balls, KERNELS.wyvill, region, 0)).toThrow(RangeError);
    expect(() => sampleGrid(balls, KERNELS.wyvill, { ...region, width: 0 }, 1)).toThrow(RangeError);
  });
});
