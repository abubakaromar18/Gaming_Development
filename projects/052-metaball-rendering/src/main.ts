import {
  DEFAULT_LAMP,
  FIELD_MODES,
  FixedStepper,
  KERNELS,
  KERNEL_NAMES,
  LavaLamp,
  MAX_SPLAT_BALLS,
  Rng,
  lampConfigFor,
  STYLE_NAMES,
  countBlobs,
  enclosedArea,
  extractContours,
  fitViewport,
  planRender,
  sampleGrid,
  screenToWorld,
  type Ball,
  type Contour,
  type Rgb,
  type Size,
  type StyleName,
} from "./core";
import { hudLines } from "./app/hud";
import { THRESHOLD_RANGE, parseLaunchOptions } from "./app/options";
import { clearOverlay, drawContours } from "./render/overlay";
import { MetaballRenderer, detectCaps } from "./render/renderer";

/** The lamp ticks at 120 Hz; stirring feels crisper than at 60. */
const STEP = 1 / 120;
const MAX_FRAME = 0.25;
/** Marching-squares grid spacing (world units) and how often it runs. */
const CONTOUR_CELL = 0.08;
const CONTOUR_EVERY = 4;
const BACKGROUND: Readonly<Record<StyleName, Rgb>> = {
  lava: [0.012, 0.008, 0.03],
  toon: [0.86, 0.82, 0.72],
  field: [0, 0, 0],
};
const CUTTER: Omit<Ball, "x" | "y"> = { radius: 0.9, weight: -1.6, color: [0, 0, 0] };

function fail(message: string): never {
  const p = document.createElement("pre");
  p.className = "error";
  p.textContent = message;
  document.body.prepend(p);
  throw new Error(message);
}

const canvas = document.querySelector<HTMLCanvasElement>("#screen") ?? fail("missing #screen canvas");
const overlay = document.querySelector<HTMLCanvasElement>("#overlay") ?? fail("missing #overlay canvas");
const hud = document.querySelector<HTMLPreElement>("#hud") ?? fail("missing #hud");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false }) ?? fail("This demo needs WebGL2.");
const overlayCtx = overlay.getContext("2d") ?? fail("Canvas 2D is unavailable.");

const params = new URLSearchParams(location.search);
const { options, errors } = parseLaunchOptions((k) => params.get(k));
if (errors.length > 0) {
  const p = document.createElement("pre");
  p.className = "error";
  p.textContent = `Ignored URL options:\n${errors.join("\n")}`;
  document.body.append(p);
}

let kernelIndex = KERNEL_NAMES.indexOf(options.kernel);
let modeIndex = FIELD_MODES.indexOf(options.mode);
let styleIndex = STYLE_NAMES.indexOf(options.style);
let threshold = options.threshold;
let count = options.count;
let seed = options.seed;
let paused = false;
let showHud = true;
let outlines = false;
let cutter = false;

let lamp = new LavaLamp(lampConfigFor(count), count, new Rng(seed));

/** Same-size blobs are added or removed in place; a new blob size means a fresh lamp. */
function setBlobCount(next: number): void {
  count = next;
  const config = lampConfigFor(count);
  if (config.maxRadius === lamp.config.maxRadius) lamp.setCount(count);
  else lamp = new LavaLamp(config, count, new Rng(seed));
}
const world: Size = { width: DEFAULT_LAMP.width, height: DEFAULT_LAMP.height };
const stepper = new FixedStepper(STEP);
const renderer = new MetaballRenderer(gl, detectCaps(gl));

/** Canvas backing stores track the screen's device pixels so edges stay one pixel soft. */
let output: Size = { width: 1, height: 1 };
const observer = new ResizeObserver(([entry]) => {
  if (!entry) return;
  const box = entry.devicePixelContentBoxSize?.[0];
  output = box
    ? { width: Math.max(1, box.inlineSize), height: Math.max(1, box.blockSize) }
    : { width: Math.max(1, Math.round(entry.contentRect.width * devicePixelRatio)), height: Math.max(1, Math.round(entry.contentRect.height * devicePixelRatio)) };
});
try {
  observer.observe(canvas, { box: "device-pixel-content-box" });
} catch {
  observer.observe(canvas);
}

const pointer = { x: 0, y: 0, inside: false, down: false, push: false };
function updatePointer(e: PointerEvent): void {
  const vp = fitViewport(output, world);
  const p = screenToWorld(e.offsetX * (output.width / canvas.clientWidth), e.offsetY * (output.height / canvas.clientHeight), vp);
  pointer.x = p.x;
  pointer.y = p.y;
  pointer.inside = p.x >= 0 && p.y >= 0 && p.x <= world.width && p.y <= world.height;
  pointer.push = e.shiftKey;
}
canvas.addEventListener("pointermove", updatePointer);
canvas.addEventListener("pointerdown", (e) => {
  updatePointer(e);
  pointer.down = true;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointerup", () => (pointer.down = false));
canvas.addEventListener("pointerleave", () => (pointer.inside = false));

const cycle = (i: number, n: number, back: boolean) => (i + (back ? n - 1 : 1)) % n;

window.addEventListener("keydown", (e) => {
  const back = e.shiftKey;
  switch (e.key.toLowerCase()) {
    case "k":
      kernelIndex = cycle(kernelIndex, KERNEL_NAMES.length, back);
      break;
    case "m":
      modeIndex = cycle(modeIndex, FIELD_MODES.length, back);
      break;
    case "s":
      styleIndex = cycle(styleIndex, STYLE_NAMES.length, back);
      break;
    case "+":
    case "=":
      setBlobCount(Math.min(MAX_SPLAT_BALLS, count < 64 ? count + 4 : count * 2));
      break;
    case "-":
    case "_":
      setBlobCount(Math.max(1, count <= 64 ? count - 4 : Math.floor(count / 2)));
      break;
    case "[":
      threshold = Math.max(THRESHOLD_RANGE.min, threshold - 0.1);
      break;
    case "]":
      threshold = Math.min(THRESHOLD_RANGE.max, threshold + 0.1);
      break;
    case "a":
      cutter = !cutter;
      break;
    case "o":
      outlines = !outlines;
      if (!outlines) clearOverlay(overlayCtx);
      break;
    case "n":
      seed += 1;
      lamp = new LavaLamp(lampConfigFor(count), count, new Rng(seed));
      break;
    case " ":
      paused = !paused;
      break;
    case "h":
      showHud = !showHud;
      hud.hidden = !showHud;
      break;
    default:
      return;
  }
  e.preventDefault();
});

/** rAF timestamps can precede performance.now() at startup, so the clock starts at the first frame. */
let last: number | null = null;
let frame = 0;
let fps = 60;
let contours: Contour[] = [];

function tick(now: number): void {
  const frameDt = last === null ? 0 : Math.min(Math.max(now - last, 0) / 1000, MAX_FRAME);
  last = now;
  if (frameDt > 0) fps += (1 / frameDt - fps) * 0.05;

  const stir = pointer.down && pointer.inside && !cutter ? { x: pointer.x, y: pointer.y, strength: pointer.push ? -1 : 1 } : undefined;
  if (!paused) stepper.advance(frameDt, (dt) => lamp.step(dt, stir));

  if (canvas.width !== output.width || canvas.height !== output.height) {
    canvas.width = overlay.width = output.width;
    canvas.height = overlay.height = output.height;
  }
  const vp = fitViewport(output, world);
  const kernel = KERNELS[KERNEL_NAMES[kernelIndex]!];
  const style = STYLE_NAMES[styleIndex]!;
  const balls = lamp.toBalls();
  if (cutter && pointer.inside) balls.push({ ...CUTTER, x: pointer.x, y: pointer.y });
  const plan = planRender(FIELD_MODES[modeIndex]!, balls, kernel, vp, renderer.caps);

  renderer.render({ plan, balls, kernel, style, threshold, background: BACKGROUND[style], output, viewport: vp });

  if (frame % CONTOUR_EVERY === 0) {
    const grid = sampleGrid(balls.slice(0, plan.ballCount), kernel, { x: 0, y: 0, ...world }, CONTOUR_CELL);
    contours = extractContours(grid, threshold);
    if (outlines) drawContours(overlayCtx, contours, vp);
  }
  if (showHud && frame % 10 === 0) {
    const blobs = countBlobs(contours);
    hud.textContent = hudLines({
      kernel: kernel.name,
      style,
      threshold,
      blobs,
      holes: contours.length - blobs,
      area: enclosedArea(contours),
      fps,
      paused,
      cutter,
      outlines,
      plan,
    }).join("\n");
  }
  frame++;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
