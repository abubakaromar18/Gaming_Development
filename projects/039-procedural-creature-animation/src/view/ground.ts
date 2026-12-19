import { range, type Arena, type Rng } from "../core";

interface Pebble {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
  readonly ry: number;
  readonly angle: number;
  readonly shade: number;
}

/** A seeded scatter of pebbles, generated once so the floor does not shimmer. */
export class Ground {
  private readonly pebbles: Pebble[];

  constructor(
    private readonly arena: Arena,
    rng: Rng,
    count = 220,
  ) {
    this.pebbles = Array.from({ length: count }, () => {
      const size = range(rng, 1.5, 6);
      return {
        x: range(rng, 0, arena.width),
        y: range(rng, 0, arena.height),
        rx: size,
        ry: size * range(rng, 0.55, 0.95),
        angle: range(rng, 0, Math.PI),
        shade: range(rng, -14, 14),
      };
    });
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.arena;
    const glow = ctx.createRadialGradient(width / 2, height / 2, 40, width / 2, height / 2, width * 0.7);
    glow.addColorStop(0, "#e3cf9f");
    glow.addColorStop(1, "#b99d68");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    for (const p of this.pebbles) {
      const base = 150 + p.shade;
      ctx.fillStyle = `rgb(${base + 20}, ${base + 5}, ${base - 25})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.rx, p.ry, p.angle, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
