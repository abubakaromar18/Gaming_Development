/**
 * Browser shell: pointer, keyboard, requestAnimationFrame, and canvas.
 * The hex library lives in ./core; drawing lives in ./view.
 */
import { Explorer, fitLayout, mulberry32, MODES, pixelToHex, World, type Layout, type OrientationName } from "./core";
import { drawExplorer } from "./view/renderer";

const FIRST_SEED = 48;
const PADDING = 24;
const MAX_FRAME_SECONDS = 0.1;

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const hud = document.querySelector<HTMLElement>("#hud");
const ctx = canvas?.getContext("2d");
if (!canvas || !ctx || !hud) throw new Error("demo markup (#game, #hud) not found");

let seed = FIRST_SEED;
let orientation: OrientationName = "pointy";
let showCoords = false;
let explorer = new Explorer(World.generate(mulberry32(seed)));
let layout: Layout = relayout();

function relayout(): Layout {
  return fitLayout(orientation, [...explorer.world.tiles.hexes()], canvas!.width, canvas!.height, PADDING);
}

function pointerHex(event: PointerEvent) {
  const rect = canvas!.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * canvas!.width;
  const y = ((event.clientY - rect.top) / rect.height) * canvas!.height;
  return pixelToHex(layout, { x, y });
}

canvas.addEventListener("pointermove", (e) => explorer.hover(pointerHex(e)));
canvas.addEventListener("pointerleave", () => explorer.hover(null));
canvas.addEventListener("pointerdown", (e) => explorer.moveTo(pointerHex(e)));

window.addEventListener("keydown", (e) => {
  const index = Number(e.key) - 1;
  if (Number.isInteger(index) && index >= 0 && index < MODES.length) {
    explorer.setMode(MODES[index]!);
    return;
  }
  switch (e.key.toLowerCase()) {
    case "f":
      orientation = orientation === "pointy" ? "flat" : "pointy";
      layout = relayout();
      break;
    case "c":
      showCoords = !showCoords;
      break;
    case "n": {
      const mode = explorer.mode;
      seed += 1;
      explorer = new Explorer(World.generate(mulberry32(seed)));
      explorer.setMode(mode);
      layout = relayout();
      break;
    }
  }
});

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
  last = now;
  explorer.update(dt);
  drawExplorer(ctx!, layout, explorer, { showCoords });
  const h = explorer.hovered;
  hud!.textContent =
    `seed ${seed} · ${orientation}-top · mode ${explorer.mode}` +
    (h ? ` · hover (${h.q}, ${h.r}) ${explorer.world.terrainAt(h)}` : "");
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
