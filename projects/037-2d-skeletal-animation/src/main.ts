/**
 * Browser shell: keyboard, pointer, requestAnimationFrame, and canvas. The
 * runtime lives in ./core and the demo's rules in ./game.
 */
import { Channel, loadRig, mulberry32, POSE_STRIDE, radToDeg, wrapAngle, type Vec2 } from "./core";
import { PoseEditor } from "./game/poseEditor";
import { World } from "./game/world";
import { pipSource } from "./rigs/pip";
import snapvineSource from "./rigs/snapvine.json";
import { drawBackdrop } from "./view/backdrop";
import { Camera } from "./view/camera";
import { drawBones, RigRenderer } from "./view/rigRenderer";

const STEP = 1 / 120;
const MAX_FRAME_SECONDS = 0.1;
const SLOW_MOTION = 0.2;
const OVERLAYS = ["none", "bones", "mesh"] as const;

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx) throw new Error("canvas #game not found");

const heroRig = loadRig(pipSource);
const vineRig = loadRig(snapvineSource);
const world = new World(heroRig, vineRig, mulberry32(37));
const editor = new PoseEditor(world.hero.animator);
const heroRenderer = new RigRenderer(heroRig);
const vineRenderer = new RigRenderer(vineRig);
const camera = new Camera(canvas.width, canvas.height, 440, 1.4);
const skinNames = [...heroRig.skins.keys()];

const held = new Set<string>();
let jumpQueued = false;
let paused = false;
let slow = false;
let overlay = 0;
let skin = 0;

const COMMANDS: Readonly<Record<string, () => void>> = {
  Space: () => (jumpQueued = true),
  KeyF: () => world.hero.flinch(),
  KeyB: () => (overlay = (overlay + 1) % OVERLAYS.length),
  KeyK: () => (skin = (skin + 1) % skinNames.length),
  KeyO: () => (slow = !slow),
  KeyP: () => (paused = !paused),
  KeyR: () => editor.reset(),
};

addEventListener("keydown", (event) => {
  held.add(event.code);
  if (event.code === "Space" || event.code.startsWith("Arrow")) event.preventDefault();
  if (!event.repeat) COMMANDS[event.code]?.();
});
addEventListener("keyup", (event) => held.delete(event.code));
// A key released while the tab is unfocused never reports keyup.
addEventListener("blur", () => held.clear());

function pointerPosition(event: PointerEvent): Vec2 {
  const box = canvas!.getBoundingClientRect();
  return camera.toWorld(
    ((event.clientX - box.left) / box.width) * canvas!.width,
    ((event.clientY - box.top) / box.height) * canvas!.height,
  );
}
canvas.addEventListener("pointerdown", (event) => {
  paused = true;
  canvas.setPointerCapture(event.pointerId);
  editor.grab(pointerPosition(event));
});
canvas.addEventListener("pointermove", (event) => {
  editor.hover(pointerPosition(event));
  editor.drag(pointerPosition(event));
});
canvas.addEventListener("pointerup", () => editor.drop());
canvas.addEventListener("pointercancel", () => editor.drop());

function stepWorld(): void {
  const left = held.has("KeyA") || held.has("ArrowLeft");
  const right = held.has("KeyD") || held.has("ArrowRight");
  world.step(
    {
      move: left === right ? 0 : left ? -1 : 1,
      run: held.has("ShiftLeft") || held.has("ShiftRight"),
      jump: jumpQueued,
      wave: held.has("KeyE"),
    },
    STEP,
  );
  jumpQueued = false;
}

let last = performance.now();
let accumulator = 0;
function frame(now: number): void {
  const elapsed = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
  last = now;
  if (!paused) accumulator += elapsed * (slow ? SLOW_MOTION : 1);
  for (; accumulator >= STEP; accumulator -= STEP) stepWorld();
  camera.x = world.hero.x;
  draw(ctx!);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function draw(c: CanvasRenderingContext2D): void {
  const skinName = skinNames[skin]!;
  drawBackdrop(c, camera);
  camera.apply(c);
  for (const vine of world.vines) vineRenderer.draw(c, vine.animator, skinName);
  heroRenderer.draw(c, world.hero.animator, skinName);
  for (const puff of world.dust.active) {
    c.fillStyle = `rgba(214, 196, 190, ${0.5 * (1 - puff.age / puff.life)})`;
    c.beginPath();
    c.arc(puff.x, puff.y, puff.radius * (1 + puff.age), 0, Math.PI * 2);
    c.fill();
  }
  if (OVERLAYS[overlay] === "mesh") heroRenderer.drawMeshes(c);
  if (OVERLAYS[overlay] === "bones" || paused) drawBones(c, world.hero.animator, editor.activeBone);
  drawStatus(c);
}

function drawStatus(c: CanvasRenderingContext2D): void {
  const { hero } = world;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = "#e8e4f0";
  c.font = "14px ui-monospace, monospace";
  const mode = paused ? "paused, drag a bone" : slow ? "slow motion" : "playing";
  c.fillText(`${hero.state} · ${Math.abs(hero.vx).toFixed(0)} u/s · ${mode} · overlay ${OVERLAYS[overlay]}`, 16, 26);

  const bone = editor.activeBone;
  if (!paused || bone === null) return;
  const { animator } = hero;
  const local = radToDeg(wrapAngle(animator.local[bone * POSE_STRIDE + Channel.Rotation]!));
  const chain: string[] = [];
  for (let i = bone; i >= 0; i = animator.skeleton.parents[i]!) chain.unshift(animator.skeleton.bones[i]!.name);
  c.fillText(`${chain.join(" > ")} · local ${local.toFixed(0)}°`, 16, 48);
}
