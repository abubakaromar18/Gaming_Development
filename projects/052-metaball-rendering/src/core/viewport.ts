export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Where the world rectangle lands on the canvas, in device pixels, y down. */
export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly pixelsPerUnit: number;
}

/** Largest whole-pixel rectangle with the world's aspect ratio, centred (letterboxed). */
export function fitViewport(output: Size, world: Size): Viewport {
  if (!(output.width > 0 && output.height > 0 && world.width > 0 && world.height > 0)) {
    throw new RangeError("output and world sizes must be positive");
  }
  const ppu = Math.min(output.width / world.width, output.height / world.height);
  const width = Math.max(1, Math.floor(world.width * ppu));
  const height = Math.max(1, Math.floor(world.height * ppu));
  return {
    x: Math.floor((output.width - width) / 2),
    y: Math.floor((output.height - height) / 2),
    width,
    height,
    pixelsPerUnit: width / world.width,
  };
}

/** Device pixel (y down) to world coordinates. */
export function screenToWorld(px: number, py: number, vp: Viewport): { x: number; y: number } {
  return { x: (px - vp.x) / vp.pixelsPerUnit, y: (py - vp.y) / vp.pixelsPerUnit };
}
