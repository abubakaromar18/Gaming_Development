/** Game-wide type vocabulary: actions, events, and the engine context specialised to them. */
import type { Bindings, EngineContext, Scene } from "../engine";
import type { RockSize } from "./config";

export type Action = "left" | "right" | "thrust" | "fire" | "pause" | "confirm" | "quit";

export const DEFAULT_BINDINGS: Bindings<Action> = {
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  thrust: ["ArrowUp", "KeyW"],
  fire: ["Space", "KeyJ"],
  pause: ["KeyP", "Escape"],
  confirm: ["Enter", "Space"],
  quit: ["KeyQ"],
};

/** Everything the game announces. Audio, UI, and scene flow subscribe to these. */
export type GameEvents = {
  shotFired: { readonly x: number; readonly y: number };
  rockDestroyed: { readonly size: RockSize; readonly x: number; readonly y: number; readonly points: number };
  shipDestroyed: { readonly x: number; readonly y: number; readonly livesLeft: number };
  shipRespawned: { readonly lives: number };
  waveStarted: { readonly wave: number; readonly rocks: number };
  extraLife: { readonly lives: number };
  gameOver: { readonly score: number; readonly wave: number };
};

export type GameCtx = EngineContext<GameEvents, Action>;
export type GameScene = Scene<GameCtx>;
