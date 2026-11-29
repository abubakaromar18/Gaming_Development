/**
 * Score and combo rules, driven entirely by gameplay events.
 *
 * Catching stars builds a combo; every `comboStep` catches raises the
 * multiplier (up to `maxMultiplier`). Missing a star or taking a rock hit
 * breaks it. The system both consumes and produces events: it turns
 * `starCaught` into `scoreChanged`, so the HUD and audio never compute points.
 */
import { combine, type Publisher, type Subscriber, type Unsubscribe } from "../core/eventBus";
import type { GameEvents } from "../core/events";

export interface HighScoreStore {
  load(): number;
  save(score: number): void;
}

export interface ScoreConfig {
  readonly starPoints: number;
  readonly goldenPoints: number;
  readonly comboStep: number;
  readonly maxMultiplier: number;
}

export const DEFAULT_SCORE_CONFIG: ScoreConfig = { starPoints: 10, goldenPoints: 50, comboStep: 5, maxMultiplier: 5 };

export function memoryHighScoreStore(initial = 0): HighScoreStore {
  let best = initial;
  return { load: () => best, save: (score) => { best = score; } };
}

export class ScoreSystem {
  private score = 0;
  private combo = 0;
  private best: number;
  private readonly unsubscribe: Unsubscribe;

  constructor(
    bus: Subscriber<GameEvents> & Publisher<GameEvents>,
    private readonly store: HighScoreStore,
    private readonly config: ScoreConfig = DEFAULT_SCORE_CONFIG,
  ) {
    if (!Number.isInteger(config.comboStep) || config.comboStep < 1) throw new RangeError("comboStep must be a positive integer");
    if (!Number.isInteger(config.maxMultiplier) || config.maxMultiplier < 1) throw new RangeError("maxMultiplier must be a positive integer");
    this.best = sanitize(store.load());

    this.unsubscribe = combine(
      bus.on("gameStarted", () => {
        this.score = 0;
        this.combo = 0;
        bus.enqueue("scoreReset", { best: this.best });
      }),
      bus.on("starCaught", ({ x, y, kind }) => {
        const previousMultiplier = this.multiplier;
        this.combo++;
        const delta = (kind === "golden" ? this.config.goldenPoints : this.config.starPoints) * this.multiplier;
        this.score += delta;
        bus.enqueue("scoreChanged", { score: this.score, delta, x, y });
        if (this.multiplier !== previousMultiplier) {
          bus.enqueue("comboChanged", { combo: this.combo, multiplier: this.multiplier, previousMultiplier });
        }
      }),
      bus.on("starMissed", () => this.breakCombo(bus)),
      bus.on("rockHit", () => this.breakCombo(bus)),
      bus.on("gameOver", () => {
        if (this.score <= this.best) return;
        const previous = this.best;
        this.best = this.score;
        this.store.save(this.best);
        bus.enqueue("highScore", { score: this.score, previous });
      }),
    );
  }

  get current(): { score: number; combo: number; multiplier: number; best: number } {
    return { score: this.score, combo: this.combo, multiplier: this.multiplier, best: this.best };
  }

  get multiplier(): number {
    return Math.min(this.config.maxMultiplier, 1 + Math.floor(this.combo / this.config.comboStep));
  }

  dispose(): void {
    this.unsubscribe();
  }

  private breakCombo(bus: Publisher<GameEvents>): void {
    if (this.combo === 0) return;
    const combo = this.combo;
    const previousMultiplier = this.multiplier;
    this.combo = 0;
    bus.enqueue("comboBroken", { combo });
    if (previousMultiplier !== 1) bus.enqueue("comboChanged", { combo: 0, multiplier: 1, previousMultiplier });
  }
}

/** A corrupt or missing stored value shouldn't crash the game; treat it as no high score. */
function sanitize(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}
