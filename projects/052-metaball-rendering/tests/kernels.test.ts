import { describe, expect, it } from "vitest";
import { KERNELS, KERNEL_NAMES, TRUNCATION, isKernelName } from "../src/core";

describe.each(KERNEL_NAMES)("%s kernel", (name) => {
  const k = KERNELS[name];

  it("is normalised so a lone ball crosses 1 exactly at its radius", () => {
    for (const r of [0.3, 1, 2.5]) expect(k.value(r * r, r * r)).toBeCloseTo(1, 12);
  });

  it("falls off monotonically with distance", () => {
    let prev = Infinity;
    for (let d = 0.1; d < k.supportScale; d += 0.05) {
      const v = k.value(d * d, 1);
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
  });

  it("is zero or below the truncation level at its support radius", () => {
    const s2 = k.supportScale * k.supportScale;
    if (k.exactSupport) expect(k.value(s2, 1)).toBe(0);
    else expect(k.value(s2, 1)).toBeCloseTo(TRUNCATION, 12);
    expect(k.value(s2 * 1.01, 1)).toBeLessThanOrEqual(TRUNCATION);
  });

  it("has a derivative that matches finite differences", () => {
    const h = 1e-6;
    for (const d2 of [0.2, 0.9, 1.7, 3]) {
      if (d2 >= k.supportScale * k.supportScale) continue;
      const numeric = (k.value(d2 + h, 1) - k.value(d2 - h, 1)) / (2 * h);
      expect(k.dValue(d2, 1)).toBeCloseTo(numeric, 5);
    }
  });

  it("scales with radius: value depends only on d/r", () => {
    expect(k.value(0.5 * 0.5 * 4, 4)).toBeCloseTo(k.value(0.5 * 0.5, 1), 12);
  });
});

describe("kernel specifics", () => {
  it("clamps the inverse-square singularity to a finite value", () => {
    const k = KERNELS["inverse-square"];
    expect(k.value(0, 1)).toBe(100);
    expect(k.dValue(0, 1)).toBe(0);
  });

  it("has Wyvill reach exactly twice the radius", () => {
    expect(KERNELS.wyvill.value(3.99, 1)).toBeGreaterThan(0);
    expect(KERNELS.wyvill.value(4, 1)).toBe(0);
  });

  it("recognises kernel names", () => {
    expect(isKernelName("gaussian")).toBe(true);
    expect(isKernelName("cubic")).toBe(false);
  });
});
