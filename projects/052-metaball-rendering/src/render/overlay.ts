import type { Contour, Viewport } from "../core";

/**
 * Draws marching-squares contours over the WebGL canvas with Canvas 2D:
 * blob rims in white, hole rims in cyan. This is the CPU's view of the
 * surface, so lining it up with the GPU image is a visual cross-check.
 */
export function drawContours(ctx: CanvasRenderingContext2D, contours: readonly Contour[], vp: Viewport): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.lineWidth = Math.max(1, vp.pixelsPerUnit / 60);
  for (const c of contours) {
    if (c.points.length < 2) continue;
    ctx.strokeStyle = c.depth % 2 === 0 ? "rgba(255,255,255,0.85)" : "rgba(80,230,255,0.9)";
    ctx.beginPath();
    const first = c.points[0]!;
    ctx.moveTo(vp.x + first.x * vp.pixelsPerUnit, vp.y + first.y * vp.pixelsPerUnit);
    for (let i = 1; i < c.points.length; i++) {
      const p = c.points[i]!;
      ctx.lineTo(vp.x + p.x * vp.pixelsPerUnit, vp.y + p.y * vp.pixelsPerUnit);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

export function clearOverlay(ctx: CanvasRenderingContext2D): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}
