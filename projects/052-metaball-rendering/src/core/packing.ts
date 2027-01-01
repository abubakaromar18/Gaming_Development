import type { Ball } from "./field";
import type { Kernel } from "./kernels";

/**
 * GPU layout of one ball: two vec4s.
 *   [x, y, radius, weight] [r, g, b, supportRadius]
 * The per-pixel shader reads them as a uniform array and the splat pass as
 * per-instance vertex attributes, so both paths share one packing routine.
 */
export const FLOATS_PER_BALL = 8;

export class PackingError extends Error {
  override readonly name = "PackingError";
}

/** Writes `balls` into `out` and returns how many were written. */
export function packBalls(balls: readonly Ball[], kernel: Kernel, out: Float32Array): number {
  if (balls.length * FLOATS_PER_BALL > out.length) {
    throw new PackingError(`buffer holds ${Math.floor(out.length / FLOATS_PER_BALL)} balls, got ${balls.length}`);
  }
  let o = 0;
  for (const b of balls) {
    if (!(b.radius > 0) || !Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.weight)) {
      throw new PackingError(`invalid ball at index ${o / FLOATS_PER_BALL}`);
    }
    out[o++] = b.x;
    out[o++] = b.y;
    out[o++] = b.radius;
    out[o++] = b.weight;
    out[o++] = b.color[0];
    out[o++] = b.color[1];
    out[o++] = b.color[2];
    out[o++] = kernel.supportScale * b.radius;
  }
  return balls.length;
}
