/**
 * Comet Catcher: the simulation.
 *
 * Move the basket, catch falling stars, dodge rocks. The simulation knows
 * nothing about score, combos, sound, or the HUD. It only *states facts* on
 * the bus ("a star was caught at (x, y)", "a rock hit, 2 lives left") and lets
 * whoever cares react. It depends on `Publisher<GameEvents>`, so it cannot
 * subscribe to anything or reach into another system.
 */
import { validateConfig, type GameConfig } from "./config";
import type { Publisher } from "./eventBus";
import type { GameEvents } from "./events";
import type { Rng } from "./rng";

export type ObjectKind = "star" | "golden" | "rock";
export type Phase = "idle" | "playing" | "paused" | "over";

export interface FallingObject {
  readonly id: number;
  readonly kind: ObjectKind;
  x: number;
  y: number;
  readonly vy: number;
}

export interface GameInput {
  /** -1 = full left, 1 = full right. Clamped. */
  readonly move: number;
}

export interface GameView {
  readonly phase: Phase;
  readonly basketX: number;
  readonly objects: readonly Readonly<FallingObject>[];
  readonly lives: number;
  readonly wave: number;
  readonly elapsed: number;
  readonly invulnerable: number;
}

export class CometGame {
  private readonly config: GameConfig;
  private rng: Rng = () => 0;
  private phase: Phase = "idle";
  private basketX = 0;
  private objects: FallingObject[] = [];
  private lives = 0;
  private wave = 1;
  private elapsed = 0;
  private invulnerable = 0;
  private spawnTimer = 0;
  private nextId = 1;

  constructor(config: GameConfig, private readonly events: Publisher<GameEvents>) {
    this.config = validateConfig(config);
  }

  /** Reset everything and begin a run driven by `rng`. Enqueues `gameStarted`. */
  start(rng: Rng): void {
    this.rng = rng;
    this.phase = "playing";
    this.basketX = this.config.width / 2;
    this.objects = [];
    this.lives = this.config.lives;
    this.wave = 1;
    this.elapsed = 0;
    this.invulnerable = 0;
    this.spawnTimer = this.spawnInterval();
    this.nextId = 1;
    this.events.enqueue("gameStarted", { lives: this.lives });
  }

  setPaused(paused: boolean): void {
    if (paused && this.phase === "playing") {
      this.phase = "paused";
      this.events.enqueue("paused");
    } else if (!paused && this.phase === "paused") {
      this.phase = "playing";
      this.events.enqueue("resumed");
    }
  }

  /**
   * Advance the simulation by `dt` seconds. Large steps are split into
   * sub-steps of at most `config.maxStep`, so a slow frame can't make a rock
   * skip over the basket.
   */
  update(dt: number, input: GameInput): void {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError(`dt must be a finite number >= 0, got ${dt}`);
    let remaining = dt;
    while (remaining > 0 && this.phase === "playing") {
      const h = Math.min(remaining, this.config.maxStep);
      this.step(h, input);
      remaining -= h;
    }
  }

  /** Put an object into play. The spawner uses it; so do scripted scenarios and tests. */
  spawn(kind: ObjectKind, x: number, y = -this.config.objectRadius): FallingObject {
    const r = this.config.objectRadius;
    const object: FallingObject = {
      id: this.nextId++,
      kind,
      x: Math.min(this.config.width - r, Math.max(r, x)),
      y,
      vy: this.fallSpeed() * (kind === "golden" ? 1.25 : 1),
    };
    this.objects.push(object);
    return object;
  }

  get view(): GameView {
    return {
      phase: this.phase,
      basketX: this.basketX,
      objects: this.objects,
      lives: this.lives,
      wave: this.wave,
      elapsed: this.elapsed,
      invulnerable: this.invulnerable,
    };
  }

  private step(h: number, input: GameInput): void {
    const c = this.config;
    this.elapsed += h;
    if (this.elapsed >= this.wave * c.waveSeconds) {
      this.wave++;
      this.events.enqueue("waveAdvanced", { wave: this.wave });
    }

    const move = Math.max(-1, Math.min(1, Number.isFinite(input.move) ? input.move : 0));
    const half = c.basketWidth / 2;
    this.basketX = Math.min(c.width - half, Math.max(half, this.basketX + move * c.basketSpeed * h));
    this.invulnerable = Math.max(0, this.invulnerable - h);

    this.spawnTimer -= h;
    while (this.spawnTimer <= 0) {
      this.spawnRandom();
      this.spawnTimer += this.spawnInterval();
    }

    const survivors: FallingObject[] = [];
    for (const object of this.objects) {
      object.y += object.vy * h;
      if (this.phase !== "playing") {
        // The run ended earlier in this step: nothing else gets reported.
        survivors.push(object);
        continue;
      }
      if (this.overlapsBasket(object)) {
        if (object.kind !== "rock") {
          this.events.enqueue("starCaught", { x: object.x, y: object.y, kind: object.kind });
          continue;
        }
        if (this.invulnerable === 0) {
          this.hitByRock(object);
          continue;
        }
      }
      if (object.y - c.objectRadius > c.height) {
        if (object.kind !== "rock") this.events.enqueue("starMissed", { x: object.x });
        continue;
      }
      survivors.push(object);
    }
    this.objects = survivors;
  }

  private hitByRock(rock: FallingObject): void {
    this.lives--;
    this.invulnerable = this.config.invulnerableSeconds;
    this.events.enqueue("rockHit", { x: rock.x, y: rock.y, livesLeft: this.lives });
    if (this.lives === 0) {
      this.phase = "over";
      this.events.enqueue("gameOver", { wave: this.wave, elapsed: this.elapsed });
    }
  }

  private overlapsBasket(object: FallingObject): boolean {
    const c = this.config;
    const r = c.objectRadius;
    return (
      Math.abs(object.x - this.basketX) <= c.basketWidth / 2 + r * 0.5 &&
      object.y + r >= c.basketY &&
      object.y - r <= c.basketY + c.basketHeight
    );
  }

  private spawnRandom(): void {
    const c = this.config;
    const rockChance = Math.min(c.maxRockChance, c.baseRockChance + c.rockChancePerWave * (this.wave - 1));
    const roll = this.rng();
    const kind: ObjectKind = roll < rockChance ? "rock" : roll < rockChance + c.goldenChance ? "golden" : "star";
    this.spawn(kind, c.objectRadius + this.rng() * (c.width - 2 * c.objectRadius));
  }

  private fallSpeed(): number {
    return this.config.baseFallSpeed + this.config.fallSpeedPerWave * (this.wave - 1);
  }

  private spawnInterval(): number {
    const c = this.config;
    return Math.max(c.minSpawnInterval, c.baseSpawnInterval * c.spawnIntervalFactor ** (this.wave - 1));
  }
}
