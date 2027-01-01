import type { Kernel } from "./kernels";
import type { Rgb } from "./color";

/**
 * One metaball. A negative weight makes an "anti-ball" that subtracts from
 * the field and carves holes and dents into its neighbours.
 */
export interface Ball {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly weight: number;
  readonly color: Rgb;
}

/** Field value, its spatial gradient, and the weighted blend of ball colours. */
export interface FieldSample {
  value: number;
  gx: number;
  gy: number;
  color: Rgb;
}

/**
 * Gathers the field at one point: loops over every ball, like the per-pixel
 * shader does. This is the reference the GPU paths are tested against.
 *
 * Colours blend by each ball's positive contribution, so a point between a red
 * and a yellow blob is orange, and anti-balls shape the surface without
 * tinting it.
 */
export function sampleField(balls: readonly Ball[], kernel: Kernel, x: number, y: number): FieldSample {
  let value = 0;
  let gx = 0;
  let gy = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let colorWeight = 0;
  for (const ball of balls) {
    const dx = x - ball.x;
    const dy = y - ball.y;
    const d2 = dx * dx + dy * dy;
    const r2 = ball.radius * ball.radius;
    if (!kernel.exactSupport && d2 > kernel.supportScale * kernel.supportScale * r2) continue;
    const v = ball.weight * kernel.value(d2, r2);
    const dv = 2 * ball.weight * kernel.dValue(d2, r2);
    value += v;
    gx += dv * dx;
    gy += dv * dy;
    if (v > 0) {
      r += v * ball.color[0];
      g += v * ball.color[1];
      b += v * ball.color[2];
      colorWeight += v;
    }
  }
  const inv = colorWeight > 0 ? 1 / colorWeight : 0;
  return { value, gx, gy, color: [r * inv, g * inv, b * inv] };
}

/** Axis-aligned region of the world. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Field values sampled at the nodes of a regular grid. Node (i, j) is at
 * (originX + i·cell, originY + j·cell); values are row-major.
 */
export interface ScalarGrid {
  readonly cols: number;
  readonly rows: number;
  readonly originX: number;
  readonly originY: number;
  readonly cell: number;
  readonly values: Float32Array;
}

/**
 * Samples the field onto a grid by *scattering*: each ball adds its
 * contribution only to the nodes inside its support square, the CPU twin of
 * the GPU splat pass. Cost is Σ (support area / cell²) instead of
 * nodes × balls, which is what makes compact kernels cheap.
 *
 * Kernels with truncated tails (inverse square, Gaussian) drop contributions
 * below TRUNCATION, exactly as `sampleField` does.
 */
export function sampleGrid(balls: readonly Ball[], kernel: Kernel, region: Rect, cell: number): ScalarGrid {
  if (!(cell > 0) || !Number.isFinite(cell)) throw new RangeError(`cell must be positive, got ${cell}`);
  if (!(region.width > 0 && region.height > 0)) throw new RangeError("region must have a positive size");
  const cols = Math.floor(region.width / cell) + 1;
  const rows = Math.floor(region.height / cell) + 1;
  const values = new Float32Array(cols * rows);
  const reach2Scale = kernel.supportScale * kernel.supportScale;

  for (const ball of balls) {
    const r2 = ball.radius * ball.radius;
    const support = kernel.supportScale * ball.radius;
    const i0 = Math.max(0, Math.ceil((ball.x - support - region.x) / cell));
    const i1 = Math.min(cols - 1, Math.floor((ball.x + support - region.x) / cell));
    const j0 = Math.max(0, Math.ceil((ball.y - support - region.y) / cell));
    const j1 = Math.min(rows - 1, Math.floor((ball.y + support - region.y) / cell));
    for (let j = j0; j <= j1; j++) {
      const dy = region.y + j * cell - ball.y;
      for (let i = i0; i <= i1; i++) {
        const dx = region.x + i * cell - ball.x;
        const d2 = dx * dx + dy * dy;
        if (d2 > reach2Scale * r2) continue;
        values[j * cols + i]! += ball.weight * kernel.value(d2, r2);
      }
    }
  }
  return { cols, rows, originX: region.x, originY: region.y, cell, values };
}
