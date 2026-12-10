/** Title screen with drifting rocks in the background. Confirm starts a game. */
import type { DrawList } from "../../engine";
import { ROCK_SHAPES } from "../assets";
import { LAYER, PALETTE } from "../render";
import type { GameCtx, GameScene } from "../types";
import { makeRock, stepRocks, type Rock } from "../world";
import type { SceneDeps } from "./deps";

export class TitleScene implements GameScene {
  readonly name = "title";
  private rocks: Rock[] = [];
  private best = 0;

  constructor(private readonly deps: SceneDeps) {}

  enter(ctx: GameCtx): void {
    this.best = this.deps.highScores.load();
    const idSource = { cfg: this.deps.cfg, nextRockId: 1 };
    this.rocks = Array.from({ length: 6 }, (_, i) =>
      makeRock(idSource, ((i % 3) + 1) as 1 | 2 | 3, ctx.rng() * ctx.width, ctx.rng() * ctx.height, ctx.rng),
    );
  }

  update(ctx: GameCtx, dt: number): void {
    stepRocks(this.rocks, dt, ctx);
    if (ctx.input.pressed("confirm")) ctx.scenes.replace(this.deps.make.play());
  }

  render(ctx: GameCtx, draw: DrawList): void {
    const shapes = ctx.assets.get(ROCK_SHAPES);
    draw.layer(LAYER.background).clear(PALETTE.background);
    draw.layer(LAYER.world);
    for (const r of this.rocks) {
      const shape = shapes[r.shape % shapes.length];
      if (shape) draw.poly(shape, r.x, r.y, { color: PALETTE.dim, lineWidth: 1.5 }, { angle: r.angle, scale: this.deps.cfg.rocks.radius[r.size] });
    }
    const cx = ctx.width / 2;
    const cy = ctx.height / 2;
    draw.layer(LAYER.hud);
    draw.text("ROCK BREAKER", cx, cy - 40, { size: 56, color: PALETTE.hud, align: "center" });
    draw.text(`BEST ${this.best}`, cx, cy + 10, { size: 16, color: PALETTE.dim, align: "center" });
    // Pulse the prompt using simulated time, never the wall clock.
    const pulse = 0.55 + 0.45 * Math.sin(ctx.time.elapsed * 4);
    draw.text("press ENTER or SPACE", cx, cy + 70, { size: 18, color: PALETTE.bullet, align: "center", alpha: pulse });
    draw.text("←/→ turn · ↑ thrust · SPACE fire · P pause", cx, ctx.height - 30, { size: 13, color: PALETTE.dim, align: "center" });
  }
}
