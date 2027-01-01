import { describe, expect, it } from "vitest";
import { HELP, formatCount, hudLines } from "../src/app/hud";
import { DEFAULT_OPTIONS, parseLaunchOptions } from "../src/app/options";
import { KERNELS, fitViewport, planRender } from "../src/core";

const lookup = (q: string) => {
  const p = new URLSearchParams(q);
  return (k: string) => p.get(k);
};

describe("parseLaunchOptions", () => {
  it("uses defaults with no query", () => {
    expect(parseLaunchOptions(lookup(""))).toEqual({ options: DEFAULT_OPTIONS, errors: [] });
  });

  it("reads every option", () => {
    const { options, errors } = parseLaunchOptions(lookup("kernel=gaussian&mode=splat&style=toon&count=200&seed=9&threshold=1.5"));
    expect(errors).toEqual([]);
    expect(options).toEqual({ kernel: "gaussian", mode: "splat", style: "toon", count: 200, seed: 9, threshold: 1.5 });
  });

  it("keeps defaults for bad values and explains each one", () => {
    const { options, errors } = parseLaunchOptions(lookup("kernel=cubic&mode=gpu&style=neon&count=0&seed=-2&threshold=abc"));
    expect(options).toEqual(DEFAULT_OPTIONS);
    expect(errors).toHaveLength(6);
    expect(errors[0]).toMatch(/kernel: "cubic"/);
    expect(errors[5]).toMatch(/threshold: "abc" is not a number/);
  });

  it("rejects blank numbers and out-of-range thresholds", () => {
    expect(parseLaunchOptions(lookup("count=")).errors).toEqual(['count: "" is not a number']);
    expect(parseLaunchOptions(lookup("threshold=9")).errors[0]).toMatch(/between/);
  });
});

describe("HUD", () => {
  it("formats big numbers", () => {
    expect(formatCount(950)).toBe("950");
    expect(formatCount(12_300)).toBe("12.3 k");
    expect(formatCount(4_500_000)).toBe("4.5 M");
    expect(formatCount(2_070_000_000)).toBe("2.07 G");
  });

  it("describes the frame, including fallbacks", () => {
    const vp = fitViewport({ width: 1600, height: 900 }, { width: 16, height: 9 });
    const balls = Array.from({ length: 70 }, () => ({ x: 1, y: 1, radius: 0.5, weight: 1, color: [1, 0, 0] as const }));
    const plan = planRender("per-pixel", balls, KERNELS.wyvill, vp, { floatTargets: true });
    const lines = hudLines({ kernel: "wyvill", style: "lava", threshold: 1, blobs: 1, holes: 0, area: 12.345, fps: 60, paused: true, cutter: true, outlines: false, plan });
    expect(lines[1]).toBe("field     splat · 70 balls + cutter");
    expect(lines[3]).toBe("shapes    1 blob, 0 holes · area 12.3 u²");
    expect(lines.some((l) => l.startsWith("! 70 balls exceed"))).toBe(true);
    expect(lines.slice(-HELP.length)).toEqual(HELP);
  });
});
