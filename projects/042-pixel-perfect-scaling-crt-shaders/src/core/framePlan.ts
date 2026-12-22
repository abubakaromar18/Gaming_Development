import type { CrtSettings } from "./crt";
import { computeViewport, nearestSpanWidths, type ScaleMode, type Size, type Viewport } from "./scaling";

/**
 * Decides, once per frame, how the virtual screen reaches the window.
 *
 * The GPU work is always two passes:
 *
 *   1. palette pass: index texture + per-line palette → RGB image at 320×180
 *   2. present pass: RGB image → viewport, with one of three filters
 *
 * Which filter, where the viewport is, and whether the result will look wrong
 * are all decided here, in plain data. The renderer just executes the plan, and
 * the tests can check every decision without a GPU.
 */

export type PresentFilter = "nearest" | "sharp" | "crt";

export interface DisplayConfig {
  readonly scaleMode: ScaleMode;
  readonly pixelAspect: number;
  readonly crt: CrtSettings;
}

export type WarningCode = "downscaled" | "uneven-pixels" | "moire" | "thin-scanlines" | "aspect-approximated";

export interface PlanWarning {
  readonly code: WarningCode;
  readonly message: string;
}

export interface FramePlan {
  readonly source: Size;
  readonly output: Size;
  readonly viewport: Viewport;
  readonly filter: PresentFilter;
  /** Distinct output widths/heights of one source pixel under nearest sampling. */
  readonly spans: { readonly x: readonly number[]; readonly y: readonly number[] };
  readonly warnings: readonly PlanWarning[];
}

/** Below this many output rows per source row, scanline gaps are too thin to read as lines. */
export const MIN_SCANLINE_SCALE = 3;

export function planFrame(config: DisplayConfig, source: Size, output: Size): FramePlan {
  const viewport = computeViewport(config.scaleMode, source, output, { pixelAspect: config.pixelAspect });
  const filter: PresentFilter = config.crt.enabled ? "crt" : config.scaleMode === "sharp" ? "sharp" : "nearest";
  const spans = {
    x: nearestSpanWidths(viewport.width, source.width),
    y: nearestSpanWidths(viewport.height, source.height),
  };

  const warnings: PlanWarning[] = [];
  const warn = (code: WarningCode, message: string): void => {
    warnings.push({ code, message });
  };

  if (viewport.scaleX < 1 || viewport.scaleY < 1) {
    warn("downscaled", "window is smaller than the virtual screen, so pixels are being dropped");
  }
  if (filter === "nearest" && (spans.x.length > 1 || spans.y.length > 1)) {
    warn("uneven-pixels", `art pixels are ${spans.x.join("/")} × ${spans.y.join("/")} output pixels`);
  }
  if (filter === "crt" && config.crt.scanlines > 0) {
    if (!Number.isInteger(viewport.scaleY)) {
      warn("moire", `scanlines at ${viewport.scaleY.toFixed(2)}× rows beat into a moiré; use integer scaling`);
    }
    if (viewport.scaleY < MIN_SCANLINE_SCALE) {
      warn("thin-scanlines", `scanlines need ≥ ${MIN_SCANLINE_SCALE} output rows per source row`);
    }
  }
  if (config.scaleMode === "integer" && viewport.integer) {
    const shape = viewport.scaleX / viewport.scaleY;
    if (Math.abs(shape / config.pixelAspect - 1) > 1e-6) {
      warn("aspect-approximated", `pixel aspect ${config.pixelAspect.toFixed(3)} drawn as ${viewport.scaleX}:${viewport.scaleY}`);
    }
  }

  return { source, output, viewport, filter, spans, warnings };
}
