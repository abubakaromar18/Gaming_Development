/**
 * Pause overlay. `transparent` lets the frozen game show through; because
 * `updateBelow` is not set, the play scene receives no updates (and so no
 * simulated time passes) while this is on top.
 */
import type { DrawList } from "../../engine";
import { LAYER, PALETTE } from "../render";
import type { GameCtx, GameScene } from "../types";
import type { SceneDeps } from "./deps";

export class PauseScene implements GameScene {
  readonly name = "pause";
  readonly transparent = true;

  constructor(private readonly deps: SceneDeps) {}

  update(ctx: GameCtx): void {
    if (ctx.input.pressed("pause") || ctx.input.pressed("confirm")) ctx.scenes.pop();
    else if (ctx.input.pressed("quit")) ctx.scenes.reset(this.deps.make.title());
  }

  render(ctx: GameCtx, draw: DrawList): void {
    draw.layer(LAYER.overlay);
    draw.rect(0, 0, ctx.width, ctx.height, { color: "#000000", fill: true, alpha: 0.55 });
    draw.text("PAUSED", ctx.width / 2, ctx.height / 2, { size: 40, color: PALETTE.hud, align: "center" });
    draw.text("P to resume · Q to quit", ctx.width / 2, ctx.height / 2 + 40, { size: 14, color: PALETTE.dim, align: "center" });
  }
}
