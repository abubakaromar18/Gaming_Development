/**
 * Composition root: the one place that knows every system exists.
 *
 * It creates the bus, the simulation, and the subscribers, and defines the
 * per-tick order: simulate (events are queued), flush (systems react,
 * possibly queueing more), then age presentational effects. No DOM here, so
 * the whole wired-up game runs headlessly in tests.
 */
import { DEFAULT_CONFIG, type GameConfig } from "./core/config";
import { EventBus, type EventBusOptions } from "./core/eventBus";
import type { GameEvents } from "./core/events";
import { CometGame, type GameInput } from "./core/game";
import { mulberry32 } from "./core/rng";
import { AudioSystem, type SoundSink } from "./systems/audio";
import { EventLog } from "./systems/eventLog";
import { HudModel } from "./systems/hud";
import { DEFAULT_SCORE_CONFIG, ScoreSystem, type HighScoreStore, type ScoreConfig } from "./systems/score";

export interface ArcadeOptions {
  readonly store: HighScoreStore;
  /** Omit for a silent game; the rest of the game is unaffected. */
  readonly sink?: SoundSink;
  readonly config?: GameConfig;
  readonly scoreConfig?: ScoreConfig;
  readonly logCapacity?: number;
  readonly busOptions?: EventBusOptions;
}

export class Arcade {
  readonly bus: EventBus<GameEvents>;
  readonly game: CometGame;
  readonly score: ScoreSystem;
  readonly hud: HudModel;
  readonly log: EventLog;
  private audio: AudioSystem | null = null;
  private readonly sink: SoundSink | undefined;
  private readonly config: GameConfig;

  constructor(options: ArcadeOptions) {
    this.config = options.config ?? DEFAULT_CONFIG;
    this.bus = new EventBus<GameEvents>(options.busOptions);
    this.game = new CometGame(this.config, this.bus);
    this.score = new ScoreSystem(this.bus, options.store, options.scoreConfig ?? DEFAULT_SCORE_CONFIG);
    this.hud = new HudModel(this.bus, { width: this.config.width, height: this.config.height });
    this.log = new EventLog(this.bus, options.logCapacity ?? 14);
    this.sink = options.sink;
    this.setAudioEnabled(this.sink !== undefined);
  }

  /** Start (or restart) a run whose spawns are fully determined by `seed`. */
  start(seed: number): void {
    this.game.start(mulberry32(seed));
    this.bus.flush();
  }

  tick(dt: number, input: GameInput): void {
    this.game.update(dt, input);
    this.bus.flush();
    this.hud.update(dt);
  }

  togglePause(): void {
    this.game.setPaused(this.game.view.phase === "playing");
    this.bus.flush();
  }

  /** Muting detaches the audio system from the bus entirely. Nothing else notices. */
  setAudioEnabled(enabled: boolean): void {
    if (enabled && !this.audio && this.sink) this.audio = new AudioSystem(this.bus, this.sink, this.config.width);
    if (!enabled && this.audio) {
      this.audio.dispose();
      this.audio = null;
    }
  }

  get audioEnabled(): boolean {
    return this.audio !== null;
  }
}
