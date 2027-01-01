import { bench, describe } from "vitest";
import { DEFAULT_LAMP, KERNELS, LavaLamp, Rng, extractContours, sampleField, sampleGrid, type Kernel } from "../src/core";

/**
 * Gather (every node loops over every ball, like the per-pixel shader)
 * versus scatter (every ball touches only the nodes in its support, like the
 * splat pass), on the CPU grid used for contours. Run with `npm run bench`.
 */
const region = { x: 0, y: 0, width: DEFAULT_LAMP.width, height: DEFAULT_LAMP.height };
const CELL = 0.08;

function gatherGrid(balls: ReturnType<LavaLamp["toBalls"]>, kernel: Kernel): Float32Array {
  const cols = Math.floor(region.width / CELL) + 1;
  const rows = Math.floor(region.height / CELL) + 1;
  const out = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out[j * cols + i] = sampleField(balls, kernel, i * CELL, j * CELL).value;
  return out;
}

for (const count of [18, 200]) {
  const balls = new LavaLamp({ ...DEFAULT_LAMP, minRadius: 0.2, maxRadius: 0.6 }, count, new Rng(1)).toBalls();
  describe(`${count} balls, 201×113 grid, Wyvill`, () => {
    bench("gather (per node, all balls)", () => {
      gatherGrid(balls, KERNELS.wyvill);
    });
    bench("scatter (per ball, its support)", () => {
      sampleGrid(balls, KERNELS.wyvill, region, CELL);
    });
    bench("scatter + marching squares", () => {
      extractContours(sampleGrid(balls, KERNELS.wyvill, region, CELL), 1);
    });
  });
}
