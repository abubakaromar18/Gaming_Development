import { describe, expect, it } from "vitest";
import { GAUSSIAN_SHARPNESS, HEAT_RAMP, INVERSE_SQUARE_CORE, KERNEL_NAMES, SHADING, STYLE_NAMES, WYVILL_SCALE } from "../src/core";
import {
  COMPOSITE_FS,
  COMPOSITE_UNIFORMS,
  PER_PIXEL_UNIFORMS,
  SPLAT_UNIFORMS,
  SPLAT_VS,
  STYLE_INDEX,
  glslFloat,
  kernelGlsl,
  perPixelFs,
  rampGlsl,
  splatFs,
} from "../src/render/shaders";

const declares = (src: string, name: string) => new RegExp(`uniform\\s+\\w+(\\s+\\w+)?\\s+${name}\\b`).test(src);

describe("shader sources", () => {
  it("write GLSL float literals", () => {
    expect(glslFloat(2)).toBe("2.0");
    expect(glslFloat(0.25)).toBe("0.25");
    expect(glslFloat(1e-7)).toBe("1e-7");
    expect(() => glslFloat(Infinity)).toThrow(RangeError);
  });

  it.each(KERNEL_NAMES)("%s: declares every uniform the renderer binds", (kernel) => {
    for (const u of PER_PIXEL_UNIFORMS) expect(declares(perPixelFs(kernel), u), u).toBe(true);
    for (const u of SPLAT_UNIFORMS) expect(declares(SPLAT_VS, u), u).toBe(true);
    expect(splatFs(kernel)).toContain("layout(location = 1) out vec4 o_color");
  });

  it("declares every composite uniform", () => {
    for (const u of COMPOSITE_UNIFORMS) expect(declares(COMPOSITE_FS, u), u).toBe(true);
  });

  it("takes kernel constants from the TypeScript reference", () => {
    expect(kernelGlsl("wyvill")).toContain(glslFloat(WYVILL_SCALE));
    expect(kernelGlsl("inverse-square")).toContain(glslFloat(INVERSE_SQUARE_CORE));
    expect(kernelGlsl("gaussian")).toContain(glslFloat(GAUSSIAN_SHARPNESS));
    expect(kernelGlsl("wyvill")).toContain("EXACT_SUPPORT = true");
    expect(kernelGlsl("gaussian")).toContain("EXACT_SUPPORT = false");
  });

  it("takes shading constants from the TypeScript reference", () => {
    for (const key of ["bevel", "gradientFloor", "ambient", "specular", "shininess", "glowRange", "glowStrength", "outlinePx", "bandStep", "gamma"] as const) {
      expect(COMPOSITE_FS, key).toContain(glslFloat(SHADING[key]));
    }
  });

  it("numbers the styles the way the shader branches on them", () => {
    STYLE_NAMES.forEach((s, i) => expect(STYLE_INDEX[s]).toBe(i));
    expect(COMPOSITE_FS).toContain(`u_style == ${STYLE_INDEX.lava}`);
    expect(COMPOSITE_FS).toContain(`u_style == ${STYLE_INDEX.toon}`);
  });

  it("turns a ramp into one mix per segment", () => {
    const src = rampGlsl("heat", HEAT_RAMP);
    expect(src.match(/mix\(/g)).toHaveLength(HEAT_RAMP.stops.length - 1);
  });
});
