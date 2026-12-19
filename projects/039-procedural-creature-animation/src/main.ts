/**
 * Browser shell: pointer, keyboard, requestAnimationFrame, and canvas. The
 * animation itself lives in ./core and the demo's rules in ./game.
 */
import { mulberry32, SPECIES, vec, type Vec2 } from "./core";
import { MAX_RESIDENTS, Terrarium } from "./game/terrarium";
import { CreatureRenderer, drawDebug } from "./view/creatureRenderer";
import { Ground } from "./view/ground";
import { lookFor } from "./view/looks";

const STEP = 1 / 120;
const MAX_FRAME_SECONDS = 0.1;
const SLOW_MOTION = 0.2;
const SEED = 39;

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx) throw new Error("canvas #game not found");

const arena = { width: canvas.width, height: canvas.height, margin: 60 };
const renderers = new Map(SPECIES.map((spec) => [spec.name, new CreatureRenderer(lookFor(spec.name))]));
const ground = new Ground(arena, mulberry32(SEED ^ 0x5eed));

let seed = SEED;
let terrarium = new Terrarium(arena, mulberry32(seed), SPECIES);
let pointer: Vec2 | null = null;
let following = false;
let debug = false;
let paused = false;
let slow = false;

const COMMANDS: Readonly<Record<string, () => void>> = {
  Tab: () => terrarium.selectNext(),
  KeyD: () => (debug = !debug),
  KeyP: () => (paused = !paused),
  KeyO: () => (slow = !slow),
  KeyR: () => (terrarium = new Terrarium(arena, mulberry32(++seed), SPECIES)),
  Digit1: () => terrarium.spawn(SPECIES[0]!, pointer ?? undefined),
  Digit2: () => terrarium.spawn(SPECIES[1]!, pointer ?? undefined),
  Digit3: () => terrarium.spawn(SPECIES[2]!, pointer ?? undefined),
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
canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture(event.pointerId);
  pointer = toWorld(event);
  following = true;
});
canvas.addEventListener("pointermove", (event) => (pointer = toWorld(event)));
canvas.addEventListener("pointerup", () => (following = false));
canvas.addEventListener("pointercancel", () => (following = false));
canvas.addEventListener("pointerleave", () => {
  if (!following) pointer = null;
});

function render(time: number): void {
  ground.draw(ctx!);
  const selected = terrarium.selected;
  for (const resident of terrarium.residents) {
    renderers.get(resident.creature.spec.name)?.draw(ctx!, resident.creature, time, resident === selected && following);
    if (debug) drawDebug(ctx!, resident.creature);
  }
  if (following && pointer) {
    ctx!.strokeStyle = "rgba(255, 250, 220, 0.9)";
    ctx!.lineWidth = 2;
    ctx!.beginPath();
    ctx!.arc(pointer.x, pointer.y, 7, 0, Math.PI * 2);
    ctx!.stroke();
  }

  ctx!.fillStyle = "rgba(40, 28, 10, 0.75)";
  ctx!.font = "13px ui-monospace, monospace";
  const name = selected ? `${selected.creature.spec.name} #${selected.id}` : "nobody";
  const flags = [paused && "paused", slow && "slow motion", debug && "constraints"].filter(Boolean).join(" · ");
  ctx!.fillText(`hold to call: ${name}   creatures ${terrarium.residents.length}/${MAX_RESIDENTS}   ${flags}`, 12, 20);
}

let last = performance.now();
let accumulator = 0;
let simTime = 0;
function frame(now: number): void {
  const elapsed = Math.min(MAX_FRAME_SECONDS, (now - last) / 1000);
  last = now;
  if (!paused) accumulator += slow ? elapsed * SLOW_MOTION : elapsed;
  while (accumulator >= STEP) {
    terrarium.step(STEP, following ? pointer : null);
    simTime += STEP;
    accumulator -= STEP;
  }
  render(simTime);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
