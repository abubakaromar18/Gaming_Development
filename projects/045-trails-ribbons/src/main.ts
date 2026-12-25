/**
 * Browser shell: pointer, keyboard, requestAnimationFrame, and canvas.
 * Simulation lives in ./core; drawing helpers in ./view.
 */
import {
  DEFAULT_SCENE,
  meshSwoosh,
  meshTrail,
  mulberry32,
  PRESETS,
  Scene,
  SWOOSH_ALPHA,
  SWOOSH_SUBDIVISIONS,
  vec,
  type RibbonMesh,
  type Vec2,
} from "./core";
import { drawMesh, type Rgb } from "./view/meshRenderer";
import * as looks from "./view/looks";

const STEP = 1 / 120;
const MAX_FRAME_SECONDS = 0.1;
const SLOW_MOTION = 0.15;
const SEED = 45;

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx) throw new Error("canvas #game not found");

const scene = new Scene({ ...DEFAULT_SCENE, width: canvas.width, height: canvas.height }, mulberry32(SEED));
let presetIndex = 0;
let pointer: Vec2 | null = null;
let fireQueued = false;
let swingQueued = false;
let smooth = true;
let wireframe = false;
let paused = false;
let slow = false;

const COMMANDS: Readonly<Record<string, () => void>> = {
  Space: () => (swingQueued = true),
  KeyS: () => (smooth = !smooth),
  KeyW: () => (wireframe = !wireframe),
  KeyP: () => (paused = !paused),
  KeyO: () => (slow = !slow),
  ...Object.fromEntries(PRESETS.map((_, i) => [`Digit${i + 1}`, () => (presetIndex = i)])),
};

addEventListener("keydown", (event) => {
  const command = COMMANDS[event.code];
  if (!command) return;
  event.preventDefault();
  if (!event.repeat) command();
});

function toWorld(event: PointerEvent): Vec2 {
  const box = canvas!.getBoundingClientRect();
  return vec(((event.clientX - box.left) / box.width) * canvas!.width, ((event.clientY - box.top) / box.height) * canvas!.height);
}
canvas.addEventListener("pointermove", (event) => (pointer = toWorld(event)));
canvas.addEventListener("pointerdown", (event) => {
  pointer = toWorld(event);
  fireQueued = true;
});
canvas.addEventListener("pointerleave", () => (pointer = null));

function render(): void {
  const c = ctx!;
  const now = scene.time;
  const preset = PRESETS[presetIndex]!;
  const color = looks.PRESET_COLORS[preset.name] ?? looks.FALLBACK_COLOR;
  let triangles = 0;
  const draw = (mesh: RibbonMesh, rgb: Rgb): void => {
    triangles += mesh.indices.length / 3;
    drawMesh(c, mesh, { color: rgb, additive: true, wireframe });
  };

  c.fillStyle = looks.BACKGROUND;
  c.fillRect(0, 0, canvas!.width, canvas!.height);
  c.fillStyle = looks.FLOOR;
  c.fillRect(0, canvas!.height - 4, canvas!.width, 4);

  for (const p of scene.projectiles) draw(meshTrail(p.trail, preset, now, smooth), color);
  draw(meshTrail(scene.cursor, preset, now, smooth), color);
  draw(meshSwoosh(scene.swoosh, SWOOSH_ALPHA, SWOOSH_SUBDIVISIONS, now, smooth), looks.SWOOSH_COLOR);

  const [pr, pg, pb] = looks.PROJECTILE_COLOR;
  c.fillStyle = `rgb(${pr}, ${pg}, ${pb})`;
  for (const p of scene.projectiles) {
    if (!p.alive) continue;
    c.beginPath();
    c.arc(p.pos.x, p.pos.y, 3.5, 0, Math.PI * 2);
    c.fill();
  }

  const pivot = scene.config.pivot;
  const blade = scene.sword.edge(pivot);
  c.strokeStyle = looks.BLADE;
  c.lineWidth = 4;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(blade.a.x, blade.a.y);
  c.lineTo(blade.b.x, blade.b.y);
  c.stroke();
  c.fillStyle = looks.PLAYER;
  c.beginPath();
  c.arc(pivot.x, pivot.y, 16, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = "rgba(220, 225, 255, 0.8)";
  c.font = "13px ui-monospace, monospace";
  const flags = [smooth ? "smoothing on" : "smoothing off", wireframe && "wireframe", paused && "paused", slow && "slow motion"]
    .filter(Boolean)
    .join(" · ");
  c.fillText(`preset ${preset.name}   trails ${scene.projectiles.length + 2}   triangles ${triangles}   ${flags}`, 12, 20);
}

let last = performance.now();
let accumulator = 0;
function frame(nowMs: number): void {
  const elapsed = Math.min(MAX_FRAME_SECONDS, (nowMs - last) / 1000);
  last = nowMs;
  if (!paused) accumulator += slow ? elapsed * SLOW_MOTION : elapsed;
  while (accumulator >= STEP) {
    scene.step({ pointer, fire: fireQueued, swing: swingQueued }, STEP);
    fireQueued = false;
    swingQueued = false;
    accumulator -= STEP;
  }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
