/**
 * Browser shell: keyboard in, requestAnimationFrame clock, canvas out.
 * The simulation runs on a fixed 120 Hz step so it behaves the same on any
 * monitor; all game rules live in ./core.
 */
import type { Dir } from "./core/direction";
import { PacmanGame } from "./core/game";
import { mulberry32 } from "./core/rng";
import { canvasSize, drawFrame } from "./render";

const STEP = 1 / 120;
/** Never simulate more than this per frame (e.g. after a background tab). */
const MAX_FRAME = 0.25;

const KEY_TO_DIR: Readonly<Record<string, Dir>> = {
  ArrowUp: "up", KeyW: "up",
  ArrowDown: "down", KeyS: "down",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
};

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx) throw new Error("canvas #game not found");

let game = new PacmanGame(mulberry32(Date.now()));
const size = canvasSize(game.maze);
canvas.width = size.width;
canvas.height = size.height;

let pendingTurn: Dir | null = null;
let showTargets = true;
let paused = false;

addEventListener("keydown", (e) => {
  const dir = KEY_TO_DIR[e.code];
  if (dir) {
    pendingTurn = dir;
    e.preventDefault();
  }
  if (e.code === "KeyT") showTargets = !showTargets;
  if (e.code === "KeyP") paused = !paused;
  if (e.code === "Enter" && game.state.phase === "gameOver") game = new PacmanGame(mulberry32(Date.now()));
});

let last = performance.now();
let accumulator = 0;
let clock = 0;

function frame(now: number): void {
  const elapsed = Math.min((now - last) / 1000, MAX_FRAME);
  last = now;
  if (!paused) {
    clock += elapsed;
    accumulator += elapsed;
    while (accumulator >= STEP) {
      // A key press is a buffered turn: hand it to exactly one step.
      game.update(STEP, { turn: pendingTurn });
      pendingTurn = null;
      accumulator -= STEP;
    }
  }
  drawFrame(ctx!, game, { showTargets, time: clock, paused });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
