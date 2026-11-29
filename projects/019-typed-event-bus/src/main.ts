/**
 * Browser shell: keyboard, a fixed-timestep requestAnimationFrame loop, and
 * the platform adapters (Web Audio, localStorage). Everything else is wired in
 * app.ts and runs the same way under test.
 */
import { Arcade } from "./app";
import { DEFAULT_CONFIG as config } from "./core/config";
import { localStorageStore } from "./platform/localStorageStore";
import { WebAudioSink } from "./platform/webAudioSink";
import { formatEntry } from "./systems/eventLog";
import { createRenderer } from "./view/render";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx) throw new Error("canvas #game not found");
canvas.width = config.width;
canvas.height = config.height;

const sink = new WebAudioSink();
const arcade = new Arcade({ store: localStorageStore("019-comet-catcher-best"), sink });
const draw = createRenderer(ctx, config);
const seedParam = Number(new URLSearchParams(location.search).get("seed"));
const nextSeed = () => (Number.isFinite(seedParam) && seedParam !== 0 ? seedParam : (Math.random() * 2 ** 32) >>> 0);

const keys = new Set<string>();
let showLog = false;

addEventListener("keydown", (e) => {
  sink.unlock();
  keys.add(e.code);
  if (e.repeat) return;
  const phase = arcade.game.view.phase;
  if (e.code === "Space" && (phase === "idle" || phase === "over")) arcade.start(nextSeed());
  if (e.code === "KeyP" || e.code === "Escape") arcade.togglePause();
  if (e.code === "KeyM") arcade.setAudioEnabled(!arcade.audioEnabled);
  if (e.code === "KeyE") showLog = !showLog;
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => {
  keys.clear();
  if (arcade.game.view.phase === "playing") arcade.togglePause();
});

function axis(): number {
  const left = keys.has("ArrowLeft") || keys.has("KeyA");
  const right = keys.has("ArrowRight") || keys.has("KeyD");
  return left === right ? 0 : left ? -1 : 1;
}

const STEP = 1 / 120;
let accumulator = 0;
let last = performance.now();

function frame(now: number): void {
  // Cap the catch-up after a long stall (tab in background) to a quarter second.
  accumulator += Math.min(0.25, (now - last) / 1000);
  last = now;
  while (accumulator >= STEP) {
    arcade.tick(STEP, { move: axis() });
    accumulator -= STEP;
  }
  draw(arcade.game.view, arcade.hud.snapshot(), {
    lines: showLog ? arcade.log.entries().map(formatEntry) : null,
    audioOn: arcade.audioEnabled,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
