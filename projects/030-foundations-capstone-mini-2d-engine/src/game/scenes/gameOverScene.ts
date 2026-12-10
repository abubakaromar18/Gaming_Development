/** Final score screen; records a new best on entry. */
import type { DrawList } from "../../engine";
import { LAYER, PALETTE } from "../render";
import type { GameCtx, GameScene } from "../types";
import type { SceneDeps } from "./deps";

/** Ignore confirm briefly so a player still hammering fire doesn't skip the screen. */
const INPUT_GRACE_SECONDS = 0.75;

export class GameOverScene implements GameScene {
  readonly name = "gameOver";
  private newBest = false;
  private shownFor = 0;

  constructor(
    private readonly deps: SceneDeps,
    readonly score: number,
    readonly wave: number,
  ) {}

  enter(): void {
    this.newBest = this.deps.highScores.submit(this.score);
  }

  update(ctx: GameCtx, dt: number): void {
    this.shownFor += dt;
    if (this.shownFor >= INPUT_GRACE_SECONDS && ctx.input.pressed("confirm")) {
      ctx.scenes.replace(this.deps.make.title());
    }
  }

  render(ctx: GameCtx, draw: DrawList): void {
    const cx = ctx.width / 2;
    const cy = ctx.height / 2;
    draw.layer(LAYER.background).clear(PALETTE.background);
    draw.layer(LAYER.hud);
    draw.text("GAME OVER", cx, cy - 50, { size: 48, color: PALETTE.hud, align: "center" });
    draw.text(`score ${this.score} · reached wave ${this.wave}`, cx, cy, { size: 18, color: PALETTE.dim, align: "center" });
    if (this.newBest) draw.text("NEW BEST!", cx, cy + 36, { size: 22, color: PALETTE.bullet, align: "center" });
    if (this.shownFor >= INPUT_GRACE_SECONDS) {
      draw.text("press ENTER", cx, cy + 90, { size: 16, color: PALETTE.dim, align: "center" });
    }
  }
}
