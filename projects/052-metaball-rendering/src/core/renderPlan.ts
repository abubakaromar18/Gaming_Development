import type { Ball } from "./field";
import type { Kernel } from "./kernels";
import type { Viewport } from "./viewport";

/**
 * The two ways to evaluate a metaball field on the GPU:
 *
 * - per-pixel: one full-screen pass whose fragment shader loops over every
 *   ball (a *gather*). Exact, simple, no extra memory, but the cost is
 *   pixels × balls and the ball list must fit in a uniform array.
 * - splat: each ball is drawn as a quad covering its support, additively
 *   blended into a floating-point field texture (a *scatter*); a second pass
 *   thresholds and shades it. Cost is the summed quad area, so thousands of
 *   small compact-support balls are cheap. Needs float render targets.
 */
export const FIELD_MODES = ["per-pixel", "splat"] as const;
export type FieldMode = (typeof FIELD_MODES)[number];

export function isFieldMode(name: string): name is FieldMode {
  return (FIELD_MODES as readonly string[]).includes(name);
}

/** 64 balls × 2 vec4 = 128 uniform vectors, well inside WebGL2's guaranteed 224. */
export const MAX_PER_PIXEL_BALLS = 64;
export const MAX_SPLAT_BALLS = 4096;

export interface RenderCaps {
  /** EXT_color_buffer_float: can render (and blend) into RGBA16F. */
  readonly floatTargets: boolean;
}

export type RenderWarning =
  | { readonly kind: "switched-to-splat"; readonly count: number; readonly limit: number }
  | { readonly kind: "no-float-targets" }
  | { readonly kind: "balls-dropped"; readonly count: number; readonly limit: number };

export interface RenderPlan {
  readonly mode: FieldMode;
  /** How many of the balls will actually be drawn. */
  readonly ballCount: number;
  readonly warnings: readonly RenderWarning[];
  /** Kernel evaluations per frame for each strategy, so the HUD can show the crossover. */
  readonly perPixelEvals: number;
  readonly splatEvals: number;
}

/**
 * Decides how to draw this frame. Pure, so every fallback rule is tested
 * without a GPU and the HUD can explain exactly what the renderer does.
 */
export function planRender(requested: FieldMode, balls: readonly Ball[], kernel: Kernel, vp: Viewport, caps: RenderCaps): RenderPlan {
  const warnings: RenderWarning[] = [];
  let mode = requested;
  if (mode === "splat" && !caps.floatTargets) {
    mode = "per-pixel";
    warnings.push({ kind: "no-float-targets" });
  }
  if (mode === "per-pixel" && balls.length > MAX_PER_PIXEL_BALLS && caps.floatTargets) {
    mode = "splat";
    warnings.push({ kind: "switched-to-splat", count: balls.length, limit: MAX_PER_PIXEL_BALLS });
  }
  const limit = mode === "splat" ? MAX_SPLAT_BALLS : MAX_PER_PIXEL_BALLS;
  const ballCount = Math.min(balls.length, limit);
  if (ballCount < balls.length) warnings.push({ kind: "balls-dropped", count: balls.length, limit });

  const pixels = vp.width * vp.height;
  let splatEvals = 0;
  for (let i = 0; i < ballCount; i++) {
    const side = Math.min(2 * kernel.supportScale * balls[i]!.radius * vp.pixelsPerUnit, Math.max(vp.width, vp.height));
    splatEvals += side * side;
  }
  // The splat path also shades every pixel once in its composite pass.
  splatEvals += pixels;
  return { mode, ballCount, warnings, perPixelEvals: pixels * ballCount, splatEvals };
}

export function describeWarning(w: RenderWarning): string {
  switch (w.kind) {
    case "switched-to-splat":
      return `${w.count} balls exceed the per-pixel limit of ${w.limit}: using splat`;
    case "no-float-targets":
      return "no float render targets (EXT_color_buffer_float): using per-pixel";
    case "balls-dropped":
      return `${w.count} balls exceed this mode's limit of ${w.limit}: extra balls not drawn`;
  }
}
