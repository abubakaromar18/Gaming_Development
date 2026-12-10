/**
 * Services shared by the game's scenes. Scenes construct each other through
 * `make`, a factory injected by `createGame`, which keeps the scene modules
 * free of import cycles (title → play → game over → title) and lets tests
 * substitute any scene.
 */
import type { GameConfig } from "../config";
import type { HighScoreStore } from "../highScores";
import type { GameScene } from "../types";

export interface SceneFactory {
  title(): GameScene;
  play(): GameScene;
  pause(): GameScene;
  gameOver(score: number, wave: number): GameScene;
}

export interface SceneDeps {
  readonly cfg: GameConfig;
  readonly highScores: HighScoreStore;
  readonly make: SceneFactory;
}
