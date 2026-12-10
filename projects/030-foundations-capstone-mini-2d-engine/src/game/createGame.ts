/**
 * Composition root for the demo game: builds the engine, registers loaders,
 * wires the scene factory, and starts on the loading screen. The browser shell
 * and the tests both call this, so they exercise the same wiring.
 */
import { Engine, LoadingScene, type Loader } from "../engine";
import { MANIFEST, registerCoreLoaders } from "./assets";
import { DEFAULT_CONFIG, type GameConfig } from "./config";
import type { HighScoreStore } from "./highScores";
import { GameOverScene } from "./scenes/gameOverScene";
import type { SceneDeps, SceneFactory } from "./scenes/deps";
import { PauseScene } from "./scenes/pauseScene";
import { PlayScene } from "./scenes/playScene";
import { TitleScene } from "./scenes/titleScene";
import { DEFAULT_BINDINGS, type Action, type GameEvents } from "./types";

export interface CreateGameOptions {
  readonly seed: number;
  readonly highScores: HighScoreStore;
  /** Loaders for platform-specific asset kinds (e.g. "sprite"). */
  readonly platformLoaders: Readonly<Record<string, Loader>>;
  readonly config?: GameConfig;
  readonly hz?: number;
}

export type Game = Engine<GameEvents, Action>;

export function createGame(options: CreateGameOptions): Game {
  const cfg = options.config ?? DEFAULT_CONFIG;
  const engine: Game = new Engine({
    bindings: DEFAULT_BINDINGS,
    seed: options.seed,
    width: cfg.width,
    height: cfg.height,
    ...(options.hz !== undefined && { hz: options.hz }),
  });

  registerCoreLoaders(engine.assets);
  for (const [kind, loader] of Object.entries(options.platformLoaders)) engine.assets.register(kind, loader);

  const make: SceneFactory = {
    title: () => new TitleScene(deps),
    play: () => new PlayScene(deps),
    pause: () => new PauseScene(deps),
    gameOver: (score, wave) => new GameOverScene(deps, score, wave),
  };
  const deps: SceneDeps = { cfg, highScores: options.highScores, make };

  engine.scenes.push(new LoadingScene<GameEvents, Action>({ manifest: MANIFEST, next: make.title, title: "ROCK BREAKER" }));
  return engine;
}
