/** Maps the y-up world onto the y-down canvas. */
import type { Vec2 } from "../core";

export class Camera {
  x = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly groundY: number,
    readonly zoom: number,
  ) {}

  /** Sets the context so that drawing calls take world coordinates. */
  apply(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(this.zoom, 0, 0, -this.zoom, this.width / 2 - this.x * this.zoom, this.groundY);
  }

  toWorld(canvasX: number, canvasY: number): Vec2 {
    return {
      x: this.x + (canvasX - this.width / 2) / this.zoom,
      y: (this.groundY - canvasY) / this.zoom,
    };
  }
}
