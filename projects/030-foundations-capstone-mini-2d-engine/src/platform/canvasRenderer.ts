/**
 * Canvas 2D backend for the engine's draw list. The only place that knows
 * about `CanvasRenderingContext2D`. Images are resolved by asset key.
 */
import type { DrawCommand, DrawList, Renderer } from "../engine";

/** A platform image plus the logical size to draw it at (it may be stored at a higher pixel ratio). */
export interface ResolvedImage {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

export type ImageResolver = (key: string) => ResolvedImage | undefined;

export class CanvasRenderer implements Renderer {
  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly resolveImage: ImageResolver,
  ) {}

  render(list: DrawList): void {
    for (const command of list.commands()) {
      this.ctx.save();
      this.draw(command);
      this.ctx.restore();
    }
  }

  private draw(c: DrawCommand): void {
    const g = this.ctx;
    switch (c.kind) {
      case "clear":
        g.fillStyle = c.color;
        g.fillRect(0, 0, g.canvas.width, g.canvas.height);
        return;
      case "rect":
        g.globalAlpha = c.style.alpha ?? 1;
        if (c.style.fill) {
          g.fillStyle = c.style.color;
          g.fillRect(c.x, c.y, c.w, c.h);
        } else {
          g.strokeStyle = c.style.color;
          g.lineWidth = c.style.lineWidth ?? 1;
          g.strokeRect(c.x, c.y, c.w, c.h);
        }
        return;
      case "circle":
        g.globalAlpha = c.style.alpha ?? 1;
        g.beginPath();
        g.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        this.paint(c.style.fill ?? false, c.style.color, c.style.lineWidth);
        return;
      case "poly": {
        g.globalAlpha = c.style.alpha ?? 1;
        g.translate(c.x, c.y);
        g.rotate(c.angle);
        g.beginPath();
        c.points.forEach((p, i) => (i === 0 ? g.moveTo(p.x * c.scale, p.y * c.scale) : g.lineTo(p.x * c.scale, p.y * c.scale)));
        if (c.closed) g.closePath();
        this.paint(c.style.fill ?? false, c.style.color, c.style.lineWidth);
        return;
      }
      case "text":
        g.globalAlpha = c.alpha;
        g.fillStyle = c.color;
        g.font = `${c.size}px ui-monospace, "SF Mono", Menlo, monospace`;
        g.textAlign = c.align;
        g.fillText(c.text, c.x, c.y);
        return;
      case "image": {
        const sprite = this.resolveImage(c.key);
        if (!sprite) return;
        g.globalAlpha = c.alpha;
        g.translate(c.x, c.y);
        g.rotate(c.angle);
        g.scale(c.scale, c.scale);
        g.drawImage(sprite.image, -sprite.width / 2, -sprite.height / 2, sprite.width, sprite.height);
        return;
      }
    }
  }

  private paint(fill: boolean, color: string, lineWidth = 1): void {
    if (fill) {
      this.ctx.fillStyle = color;
      this.ctx.fill();
    } else {
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = lineWidth;
      this.ctx.lineJoin = "round";
      this.ctx.stroke();
    }
  }
}
