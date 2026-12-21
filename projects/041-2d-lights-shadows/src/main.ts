import { fromAngle, add, type LightShape, type Rgb } from "./core";
import { parseLevel, type Level } from "./game/level";
import { StealthGame, type GameInput } from "./game/stealthGame";
import vaultData from "./levels/vault.json";
import { drawHud } from "./render/hud";
import { worldToClip } from "./render/gl";
import { LightRenderer } from "./render/lightRenderer";
import { SceneRenderer, ShapeBatch } from "./render/sceneRenderer";

/** Simulation rate. Rendering runs at display rate and consumes whole steps. */
const STEP = 1 / 120;
/** Longest frame the simulation will catch up on, so a background tab doesn't fast-forward. */
const MAX_FRAME = 0.25;
const AMBIENT: Rgb = [0.012, 0.013, 0.02];
const QUALITY = [
  { label: "hard shadows", samples: 1 },
  { label: "soft ×6", samples: 6 },
  { label: "soft ×16", samples: 16 },
] as const;

function fail(message: string): never {
  const p = document.createElement("pre");
  p.className = "error";
  p.textContent = message;
  document.body.prepend(p);
  throw new Error(message);
}

const glCanvas = document.querySelector<HTMLCanvasElement>("#game") ?? fail("missing #game canvas");
const hudCanvas = document.querySelector<HTMLCanvasElement>("#hud") ?? fail("missing #hud canvas");
const gl = glCanvas.getContext("webgl2", { antialias: true, alpha: false }) ?? fail("This demo needs WebGL2.");
const hud = hudCanvas.getContext("2d") ?? fail("2D canvas unavailable");

const level: Level = parseLevel(vaultData);
const { maxX: worldW, maxY: worldH } = level.bounds;
for (const c of [glCanvas, hudCanvas]) {
  c.width = worldW;
  c.height = worldH;
}

const view = worldToClip(worldW, worldH);
const lightRenderer = new LightRenderer(gl, worldW, worldH);
const scene = new SceneRenderer(gl);
const fill = new ShapeBatch();
const lines = new ShapeBatch();

const params = new URLSearchParams(location.search);
let seed = Number.parseInt(params.get("seed") ?? "1", 10) || 1;
let game = new StealthGame(level, seed);
let quality = 2;
let debug = false;
let paused = false;
let sinceGem = Infinity;

const held = new Set<string>();
window.addEventListener("keydown", (e) => {
  held.add(e.code);
  if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
  if (e.repeat) return;
  switch (e.code) {
    case "KeyV":
      debug = !debug;
      break;
    case "KeyP":
      paused = !paused;
      break;
    case "KeyR":
      game = new StealthGame(level, seed);
      break;
    case "KeyN":
      seed += 1;
      game = new StealthGame(level, seed);
      break;
    case "Digit1":
    case "Digit2":
    case "Digit3":
      quality = Number(e.code.slice(5)) - 1;
      break;
  }
});
window.addEventListener("keyup", (e) => held.delete(e.code));
window.addEventListener("blur", () => held.clear());

function readInput(): GameInput {
  const axis = (neg: string[], pos: string[]) =>
    (pos.some((k) => held.has(k)) ? 1 : 0) - (neg.some((k) => held.has(k)) ? 1 : 0);
  return {
    moveX: axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"]),
    moveY: axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]),
    sneak: held.has("ShiftLeft") || held.has("ShiftRight"),
  };
}

let last = performance.now();
let accumulator = 0;
let fps = 60;

function frame(now: number): void {
  const frameDt = Math.min(MAX_FRAME, (now - last) / 1000);
  last = now;
  fps += (1 / Math.max(frameDt, 1e-3) - fps) * 0.05;
  const input = readInput();

  if (!paused) {
    accumulator += frameDt;
    while (accumulator >= STEP) {
      for (const e of game.step(input, STEP)) if (e.type === "gem") sinceGem = 0;
      accumulator -= STEP;
      sinceGem += STEP;
    }
  }

  // Lighting for display. The game already cast hard-shadow guard lights for
  // its rules; display casts again at the chosen soft-shadow quality.
  game.caster.resetStats();
  const t0 = performance.now();
  const samples = QUALITY[quality]!.samples;
  const shapes: LightShape[] = game.lights(input.sneak).map((l) => game.caster.cast(l, samples));
  const castMs = performance.now() - t0;

  lightRenderer.render(shapes, AMBIENT, view);
  scene.drawFloor(lightRenderer.target, worldW, worldH, 1.8);
  drawWorld();
  if (debug) drawDebug(shapes);

  drawHud(hud, {
    levelName: level.name,
    seed,
    gemsTaken: game.gems.length - game.gemsLeft,
    gemsTotal: game.gems.length,
    detection: game.detection,
    exposure: game.exposure,
    phase: game.phase,
    paused,
    quality: QUALITY[quality]!.label,
    hdr: lightRenderer.target.hdr,
    stats: game.caster.stats,
    castMs,
    triangles: lightRenderer.triangleCount,
    fps,
    sinceGem,
  });
  requestAnimationFrame(frame);
}

function drawWorld(): void {
  fill.clear();
  for (const wall of game.occluders) fill.polygon(wall, [0.16, 0.15, 0.2, 1]);
  for (const gem of game.gems) {
    if (gem.collected) continue;
    const p = gem.position;
    const s = 8 + Math.sin(game.time * 3 + gem.pulsePhase);
    fill.polygon(
      [
        { x: p.x, y: p.y - s * 1.3 },
        { x: p.x + s, y: p.y },
        { x: p.x, y: p.y + s * 1.3 },
        { x: p.x - s, y: p.y },
      ],
      [0.6, 0.97, 1, 1],
    );
  }
  for (const g of game.guards) {
    fill.circle(g.position, 9, [0.95, 0.9, 0.75, 1], 14);
    fill.circle(add(g.position, fromAngle(g.heading, 9)), 4, [0.3, 0.25, 0.2, 1], 10);
  }
  const d = game.detection;
  const r = game.config.playerRadius;
  fill.circle(game.player, r + 2, [0.08, 0.07, 0.09, 1]);
  fill.circle(game.player, r, [0.55 + 0.45 * d, 0.62 * (1 - d) + 0.15, 0.45 * (1 - d) + 0.1, 1]);
  scene.drawShapes(fill, view, "triangles");
}

function drawDebug(shapes: readonly LightShape[]): void {
  lines.clear();
  for (const s of game.caster.segments) lines.line(s.a, s.b, [0.3, 0.9, 1, 0.9]);
  for (const shape of shapes) {
    const first = shape.samples[0];
    if (first) lines.outline(first.polygon, [1, 0.9, 0.3, 0.55]);
  }
  scene.drawShapes(lines, view, "lines");
}

glCanvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  fail("The WebGL context was lost. Reload the page to continue.");
});

requestAnimationFrame((t) => {
  last = t;
  requestAnimationFrame(frame);
});
