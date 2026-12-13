/**
 * Browser playground: the only impure file. It owns the requestAnimationFrame
 * loop, turns input into tweens, and hands the engine a clamped dt. Every
 * moving thing on screen is a plain object that a tween writes into.
 */
import {
  createRng,
  easings,
  normalizeTiming,
  sampleTiming,
  stagger,
  TweenEngine,
  type StaggerFrom,
} from "./core";
import { clear, drawGallery, drawPanel, drawStage, drawStagger, drawTimeline, type Ball, type Card } from "./view/draw";
import { CANVAS, contains, GALLERY, galleryHit, STAGE, STAGGER, TIMELINE } from "./view/layout";

const canvas = document.querySelector<HTMLCanvasElement>("#playground");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx) throw new Error("canvas #playground not found");
canvas.width = CANVAS.w;
canvas.height = CANVAS.h;

const engine = new TweenEngine();
const entries = Object.entries(easings);
let selected = entries.findIndex(([name]) => name === "backOut");

// Gallery clock: dogfooding a looping tween instead of a hand-rolled timer.
const gallery = { phase: 0 };
engine.to(gallery, { phase: 1 }, { duration: 1.6, repeat: Infinity, repeatDelay: 0.5 });

// Stage: click to send the ball there with the selected easing.
const ball: Ball = { x: STAGE.x + STAGE.w / 2, y: STAGE.y + STAGE.h / 2 };
let target: Ball | null = null;
let slowMo = false;

function sendBall(x: number, y: number): void {
  target = { x, y };
  const [, ease] = entries[selected]!;
  // overwrite: a new click steals x/y from the tween still in flight.
  engine.to(ball, { x, y }, { duration: 0.9, ease, overwrite: true, timeScale: slowMo ? 0.25 : 1 });
}

// Timeline: a little choreographed "card reveal" that loops back and forth.
const card: Card = { x: 0, scale: 1, angle: 0, hue: 200, alpha: 1 };
const fx = { flash: 0 };
const REPEAT_DELAY = 0.4;
const timeline = engine.timeline({ repeat: Infinity, yoyo: true, repeatDelay: REPEAT_DELAY });
timeline
  .to(card, { x: 140, alpha: 1 }, { duration: 0.6, ease: easings.backOut, from: { alpha: 0 } })
  .label("pop")
  .to(card, { scale: 1.6 }, { duration: 0.5, ease: easings.elasticOut })
  .to(card, { angle: Math.PI }, { duration: 0.5, ease: easings.cubicInOut }, "pop+=0.1")
  .to(card, { hue: 330 }, { duration: 0.8 }, "<")
  .label("dash", "+=0.1")
  .call(() => engine.to(fx, { flash: 0 }, { duration: 0.3, from: { flash: 1 }, overwrite: true }), "dash")
  .to(card, { x: 470, scale: 1 }, { duration: 0.7, ease: easings.expoInOut }, "dash");
const loopTiming = normalizeTiming({ duration: timeline.duration, repeat: Infinity, yoyo: true, repeatDelay: REPEAT_DELAY });
let timelinePaused = false;

// Stagger: a row of dots bobbing as a wave from a chosen origin.
const ORIGINS: readonly StaggerFrom[] = ["center", "start", "end", "edges", "random"];
let originIndex = 0;
let staggerSeed = 1;
const dots = Array.from({ length: 18 }, () => ({ y: 0 }));

function startWave(): void {
  const from = ORIGINS[originIndex]!;
  for (const dot of dots) {
    engine.killTweensOf(dot);
    dot.y = 0;
  }
  const delays = stagger(dots.length, 0.07, { from, rng: createRng(staggerSeed++) });
  dots.forEach((dot, i) =>
    engine.to(dot, { y: 1 }, { duration: 0.55, delay: delays[i], repeat: Infinity, yoyo: true, ease: easings.sineInOut }),
  );
}
startWave();

function toCanvas(e: PointerEvent): { x: number; y: number } {
  const rect = canvas!.getBoundingClientRect();
  return { x: ((e.clientX - rect.left) / rect.width) * CANVAS.w, y: ((e.clientY - rect.top) / rect.height) * CANVAS.h };
}

canvas.addEventListener("pointerdown", (e) => {
  const { x, y } = toCanvas(e);
  const hit = galleryHit(x, y, entries.length);
  if (hit >= 0) selected = hit;
  else if (contains(STAGE, x, y)) sendBall(x, y);
  else if (contains(STAGGER, x, y)) {
    originIndex = (originIndex + 1) % ORIGINS.length;
    startWave();
  }
});

addEventListener("keydown", (e) => {
  switch (e.code) {
    case "Space":
      timelinePaused = !timelinePaused;
      if (timelinePaused) engine.pause(timeline);
      else engine.resume(timeline);
      break;
    case "ArrowLeft":
    case "ArrowRight":
      if (!timelinePaused) return;
      engine.seek(timeline, Math.max(0, engine.timeOf(timeline) + (e.code === "ArrowLeft" ? -0.05 : 0.05)));
      break;
    case "KeyT":
      slowMo = !slowMo;
      break;
    case "KeyS":
      originIndex = (originIndex + 1) % ORIGINS.length;
      startWave();
      break;
    default:
      return;
  }
  e.preventDefault();
});

// A long frame (tab switch, debugger) would otherwise teleport every tween.
const MAX_DT = 0.1;
let last = performance.now();

function frame(now: number): void {
  const dt = Math.min(MAX_DT, (now - last) / 1000);
  last = now;
  engine.update(dt);

  clear(ctx!);
  drawPanel(ctx!, GALLERY, "easing gallery", "click a curve to select");
  drawGallery(ctx!, entries, selected, gallery.phase);
  drawPanel(ctx!, STAGE, `stage · ${entries[selected]![0]}`, "click to move · T slow-mo");
  drawStage(ctx!, ball, target, slowMo);
  drawPanel(ctx!, TIMELINE, "timeline · repeat ∞ · yoyo", "space pause");
  drawTimeline(ctx!, TIMELINE, card, fx.flash, {
    playhead: sampleTiming(loopTiming, engine.timeOf(timeline)).progress,
    labels: ["pop", "dash"].map((name) => ({ name, at: timeline.labelTime(name) / timeline.duration })),
    paused: timelinePaused,
  });
  drawPanel(ctx!, STAGGER, "stagger", "click or S: origin");
  drawStagger(ctx!, STAGGER, dots, String(ORIGINS[originIndex]));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
