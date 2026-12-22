import { describe, expect, it } from "vitest";
import { CRT_PRESETS, planFrame, type DisplayConfig, type FramePlan } from "../src/core";
import { hudLines } from "../src/demo/hudText";

const SRC = { width: 320, height: 180 };
const config = (overrides: Partial<DisplayConfig> = {}): DisplayConfig => ({
  scaleMode: "integer",
  pixelAspect: 1,
  crt: CRT_PRESETS.off,
  ...overrides,
});
const codes = (plan: FramePlan) => plan.warnings.map((w) => w.code);

describe("planFrame", () => {
  it("integer scale with nearest sampling has even pixels and no warnings", () => {
    const plan = planFrame(config(), SRC, { width: 1366, height: 768 });
    expect(plan.filter).toBe("nearest");
    expect(plan.spans).toEqual({ x: [4], y: [4] });
    expect(plan.warnings).toEqual([]);
  });

  it("fit mode with nearest sampling warns about uneven pixels", () => {
    const plan = planFrame(config({ scaleMode: "fit" }), SRC, { width: 1366, height: 768 });
    expect(plan.spans.x).toEqual([4, 5]);
    expect(codes(plan)).toEqual(["uneven-pixels"]);
  });

  it("sharp mode picks the sharp filter, which makes uneven pixels a non-issue", () => {
    const plan = planFrame(config({ scaleMode: "sharp" }), SRC, { width: 1366, height: 768 });
    expect(plan.filter).toBe("sharp");
    expect(plan.warnings).toEqual([]);
  });

  it("the CRT pass overrides the filter and is clean at integer scale", () => {
    const plan = planFrame(config({ crt: CRT_PRESETS.consumer }), SRC, { width: 1920, height: 1080 });
    expect(plan.filter).toBe("crt");
    expect(plan.warnings).toEqual([]);
  });

  it("scanlines at a fractional row height warn about moiré", () => {
    const plan = planFrame(config({ scaleMode: "fit", crt: CRT_PRESETS.consumer }), SRC, { width: 1366, height: 768 });
    expect(codes(plan)).toContain("moire");
  });

  it("scanlines at 2× are too thin to read", () => {
    const plan = planFrame(config({ crt: CRT_PRESETS.monitor }), SRC, { width: 700, height: 400 });
    expect(plan.viewport.scaleY).toBe(2);
    expect(codes(plan)).toEqual(["thin-scanlines"]);
  });

  it("reports when non-square pixels can only be approximated with whole numbers", () => {
    const plan = planFrame(config({ pixelAspect: 8 / 7 }), SRC, { width: 1920, height: 1080 });
    expect([plan.viewport.scaleX, plan.viewport.scaleY]).toEqual([6, 5]);
    expect(codes(plan)).toEqual(["aspect-approximated"]);
  });

  it("warns when the window is too small to show every pixel", () => {
    const plan = planFrame(config(), SRC, { width: 240, height: 135 });
    expect(codes(plan)).toContain("downscaled");
  });
});

describe("hudLines", () => {
  it("summarises the plan and lists its warnings", () => {
    const plan = planFrame(config({ scaleMode: "fit" }), SRC, { width: 1366, height: 768 });
    const lines = hudLines({
      plan,
      crtPreset: "off",
      aspectLabel: "1:1",
      theme: "dusk",
      pattern: true,
      paused: false,
      pointer: { x: 12, y: 40 },
      frameMs: 0.42,
    });
    expect(lines[1]).toContain("1365×768 at (0, 0)");
    expect(lines[2]).toContain("4/5 × 4/5");
    expect(lines[4]).toContain("(12, 40)");
    expect(lines[4]).toContain("TEST PATTERN");
    expect(lines.at(-1)).toMatch(/^⚠ art pixels are 4\/5/);
  });
});
