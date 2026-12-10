/**
 * Gameplay. Owns the world for its lifetime and subscribes to `gameOver` in
 * `enter`, unsubscribing in `exit`, so a finished game can't leave a listener
 * behind that fires into a dead scene. After game over the world keeps running
 * for a moment so the final explosion plays out before the results screen.
 */
import type { DrawList } from "../../engine";
import { ROCK_SHAPES } from "../assets";
import { renderHud, renderWorld } from "../render";
import type { GameCtx, GameScene } from "../types";
import { createWorld, updateWorld, type World } from "../world";
import type { SceneDeps } from "./deps";

/** Seconds the final explosion plays out before the game-over screen. */
export const GAME_OVER_DELAY = 2;

export class PlayScene implements GameScene {
  readonly name = "play";
  private worldState: World | undefined;
  private unsubscribers: Array<() => void> = [];
  private best = 0;
  private finalResult: { score: number; wave: number; remaining: number } | undefined;

  constructor(private readonly deps: SceneDeps) {}

  /** The live world, exposed for debugging tools and tests. */
  get world(): World {
    if (!this.worldState) throw new Error("PlayScene has not been entered");
    return this.worldState;
  }

  enter(ctx: GameCtx): void {
    this.best = this.deps.highScores.load();
    this.worldState = createWorld(this.deps.cfg, ctx.rng, ctx.events);
    this.unsubscribers.push(
      ctx.events.on("gameOver", ({ score, wave }) => {
        this.finalResult = { score, wave, remaining: GAME_OVER_DELAY };
      }),
    );
  }

  exit(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers = [];
  }

  update(ctx: GameCtx, dt: number): void {
    const { input } = ctx;
    if (this.finalResult) {
      this.finalResult.remaining -= dt;
      if (this.finalResult.remaining <= 0) {
        ctx.scenes.replace(this.deps.make.gameOver(this.finalResult.score, this.finalResult.wave));
        return;
      }
    } else if (input.pressed("pause")) {
      ctx.scenes.push(this.deps.make.pause());
      return;
    }
    updateWorld(
      this.world,
      { turn: input.axis("left", "right"), thrust: input.held("thrust"), fire: input.held("fire") },
      dt,
      ctx.rng,
      ctx.events,
    );
  }

  render(ctx: GameCtx, draw: DrawList): void {
    renderWorld(this.world, ctx.assets.get(ROCK_SHAPES), draw, ctx.time.alpha, ctx.time.step);
    renderHud(this.world, this.best, draw);
  }
}
