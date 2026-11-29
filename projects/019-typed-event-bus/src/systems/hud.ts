/**
 * The HUD's view model. It learns everything it shows from events (score,
 * lives, wave, multiplier) and owns purely presentational state: floating
 * "+50" popups, the hit flash, the wave banner. The renderer reads
 * `snapshot()`; it never touches the game or the score system.
 */
import { combine, type Subscriber, type Unsubscribe } from "../core/eventBus";
import type { GameEvents } from "../core/events";

export type Tone = "good" | "gold" | "bad";

export interface Popup {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly tone: Tone;
  /** 0 when spawned, 1 when it disappears. */
  readonly progress: number;
}

export interface HudSnapshot {
  readonly score: number;
  readonly best: number;
  readonly lives: number;
  readonly wave: number;
  readonly multiplier: number;
  readonly paused: boolean;
  /** 1 right after a hit, fading to 0. */
  readonly flash: number;
  readonly banner: string | null;
  readonly popups: readonly Popup[];
  readonly result: { readonly score: number; readonly wave: number; readonly newBest: boolean } | null;
}

export interface HudTiming {
  readonly popupSeconds: number;
  readonly flashSeconds: number;
  readonly bannerSeconds: number;
  readonly maxPopups: number;
}

export const DEFAULT_HUD_TIMING: HudTiming = { popupSeconds: 0.9, flashSeconds: 0.35, bannerSeconds: 1.8, maxPopups: 24 };

interface LivePopup {
  text: string;
  x: number;
  y: number;
  tone: Tone;
  age: number;
}

export class HudModel {
  private score = 0;
  private best = 0;
  private lives = 0;
  private wave = 1;
  private multiplier = 1;
  private paused = false;
  private flash = 0;
  private banner: { text: string; age: number } | null = null;
  private popups: LivePopup[] = [];
  private result: HudSnapshot["result"] = null;
  private readonly unsubscribe: Unsubscribe;

  /** `field` is the playfield size, used to place popups that have no position of their own. */
  constructor(
    bus: Subscriber<GameEvents>,
    private readonly field: { readonly width: number; readonly height: number },
    private readonly timing: HudTiming = DEFAULT_HUD_TIMING,
  ) {
    for (const [key, value] of Object.entries(timing)) {
      if (!(value > 0)) throw new RangeError(`${key} must be positive, got ${value}`);
    }
    this.unsubscribe = combine(
      bus.on("gameStarted", ({ lives }) => {
        this.lives = lives;
        this.wave = 1;
        this.multiplier = 1;
        this.paused = false;
        this.flash = 0;
        this.popups = [];
        this.result = null;
        this.showBanner("WAVE 1");
      }),
      bus.on("scoreReset", ({ best }) => {
        this.score = 0;
        this.best = best;
      }),
      bus.on("scoreChanged", ({ score, delta, x, y }) => {
        this.score = score;
        this.best = Math.max(this.best, score);
        this.addPopup(`+${delta}`, x, y, delta >= 50 ? "gold" : "good");
      }),
      bus.on("comboChanged", ({ multiplier }) => {
        this.multiplier = multiplier;
      }),
      bus.on("comboBroken", ({ combo }) => {
        if (combo >= 3) this.addPopup(`combo ${combo} lost`, this.field.width / 2, this.field.height / 2, "bad");
      }),
      bus.on("rockHit", ({ x, y, livesLeft }) => {
        this.lives = livesLeft;
        this.flash = 1;
        this.addPopup("ouch", x, y, "bad");
      }),
      bus.on("waveAdvanced", ({ wave }) => {
        this.wave = wave;
        this.showBanner(`WAVE ${wave}`);
      }),
      bus.on("paused", () => { this.paused = true; }),
      bus.on("resumed", () => { this.paused = false; }),
      bus.on("gameOver", ({ wave }) => {
        this.result = { score: this.score, wave, newBest: false };
        this.banner = null;
      }),
      bus.on("highScore", ({ score }) => {
        if (this.result) this.result = { ...this.result, newBest: true };
        this.best = score;
      }),
    );
  }

  /** Age the presentational effects. Called every frame, even while paused or after game over. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError(`dt must be a finite number >= 0, got ${dt}`);
    const t = this.timing;
    this.flash = Math.max(0, this.flash - dt / t.flashSeconds);
    for (const popup of this.popups) popup.age += dt;
    this.popups = this.popups.filter((p) => p.age < t.popupSeconds);
    if (this.banner) {
      this.banner.age += dt;
      if (this.banner.age >= t.bannerSeconds) this.banner = null;
    }
  }

  snapshot(): HudSnapshot {
    return {
      score: this.score,
      best: this.best,
      lives: this.lives,
      wave: this.wave,
      multiplier: this.multiplier,
      paused: this.paused,
      flash: this.flash,
      banner: this.banner?.text ?? null,
      popups: this.popups.map((p) => ({ text: p.text, x: p.x, y: p.y, tone: p.tone, progress: p.age / this.timing.popupSeconds })),
      result: this.result,
    };
  }

  dispose(): void {
    this.unsubscribe();
  }

  private addPopup(text: string, x: number, y: number, tone: Tone): void {
    this.popups.push({ text, x, y, tone, age: 0 });
    // Bound the list so a flood of events can't grow it without limit; drop the oldest.
    if (this.popups.length > this.timing.maxPopups) this.popups.shift();
  }

  private showBanner(text: string): void {
    this.banner = { text, age: 0 };
  }
}
