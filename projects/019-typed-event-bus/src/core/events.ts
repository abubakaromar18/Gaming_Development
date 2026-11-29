/**
 * The game's event map: the single contract between the simulation and every
 * system that reacts to it. Adding a field here is a compile error at every
 * emitter that forgets it; renaming an event breaks every listener at once.
 *
 * Gameplay facts are emitted by the simulation (`CometGame`). Derived facts
 * (`scoreChanged`, `comboChanged`, ...) are emitted by `ScoreSystem`, which
 * shows systems can be both consumers and producers on the same bus.
 */
import type { ObjectKind } from "./game";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type GameEvents = {
  // --- emitted by the simulation ---
  gameStarted: { readonly lives: number };
  starCaught: Point & { readonly kind: Exclude<ObjectKind, "rock"> };
  starMissed: { readonly x: number };
  rockHit: Point & { readonly livesLeft: number };
  waveAdvanced: { readonly wave: number };
  gameOver: { readonly wave: number; readonly elapsed: number };
  paused: void;
  resumed: void;

  // --- emitted by ScoreSystem ---
  scoreReset: { readonly best: number };
  scoreChanged: Point & { readonly score: number; readonly delta: number };
  comboChanged: { readonly combo: number; readonly multiplier: number; readonly previousMultiplier: number };
  comboBroken: { readonly combo: number };
  highScore: { readonly score: number; readonly previous: number };
};

export type GameEventName = keyof GameEvents;
