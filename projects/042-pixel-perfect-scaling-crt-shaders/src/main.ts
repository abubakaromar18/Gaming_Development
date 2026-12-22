import {
  CRT_PRESETS,
  CRT_PRESET_NAMES,
  Crossfade,
  IndexedSurface,
  PaletteImage,
  SCALE_MODES,
  deviceSize,
  planFrame,
  screenToVirtual,
  type FramePlan,
  type Size,
} from "./core";
import { HarborScene, VIRTUAL } from "./demo/harbor";
import { hudLines } from "./demo/hudText";
import { PIXEL_ASPECTS, parseLaunchOptions } from "./demo/options";
import { renderTestPattern } from "./demo/testPattern";
import { THEMES, type Theme } from "./demo/themes";
import { Presenter } from "./render/presenter";

/** Pixel-art games tick at 60 Hz; the display may run faster or slower. */
const STEP = 1 / 60;
const MAX_FRAME = 0.25;
const FADE_SECONDS = 1.5;

function fail(message: string): never {
  const p = document.createElement("pre");
  p.className = "error";
  p.textContent = message;
  document.body.prepend(p);
  throw new Error(message);
}

const canvas = document.querySelector<HTMLCanvasElement>("#screen") ?? fail("missing #screen canvas");
const hud = document.querySelector<HTMLPreElement>("#hud") ?? fail("missing #hud");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false }) ?? fail("This demo needs WebGL2.");

const params = new URLSearchParams(location.search);
const { options, errors } = parseLaunchOptions((k) => params.get(k), THEMES.map((t) => t.name));
if (errors.length > 0) {
  const p = document.createElement("pre");
  p.className = "error";
  p.textContent = `Ignored URL options:\n${errors.join("\n")}`;
  document.body.append(p);
}

let scaleMode = options.scaleMode;
let crtIndex = CRT_PRESET_NAMES.indexOf(options.crtPreset);
let aspectIndex = options.aspect;
let themeIndex = options.theme;
let seed = options.seed;
let pattern = options.pattern;
let paused = false;
let showHud = true;

let scene = new HarborScene(seed);
const fade = new Crossfade<Theme>(THEMES[themeIndex]!);
const surface = new IndexedSurface(VIRTUAL.width, VIRTUAL.height);
const palette = new PaletteImage(VIRTUAL.height);
const presenter = new Presenter(gl, VIRTUAL);

/**
 * The canvas backing store must match the screen's device pixels exactly, or
 * the browser rescales our carefully integer-scaled image and blurs it.
 * `device-pixel-content-box` gives that size directly; older browsers fall
 * back to CSS size × devicePixelRatio, which can be off by a pixel.
 */
let output: Size = deviceSize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio);
const observer = new ResizeObserver(([entry]) => {
  if (!entry) return;
  const box = entry.devicePixelContentBoxSize?.[0];
  output = box
    ? { width: Math.max(1, box.inlineSize), height: Math.max(1, box.blockSize) }
    : deviceSize(entry.contentRect.width, entry.contentRect.height, devicePixelRatio);
});
try {
  observer.observe(canvas, { box: "device-pixel-content-box" });
} catch {
  observer.observe(canvas);
}

const crt = () => CRT_PRESETS[CRT_PRESET_NAMES[crtIndex]!];
const next = (i: number, n: number, dir = 1) => (i + dir + n) % n;

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  const dir = e.shiftKey ? -1 : 1;
  switch (e.code) {
    case "Digit1":
    case "Digit2":
    case "Digit3":
    case "Digit4":
      scaleMode = SCALE_MODES[Number(e.code.slice(5)) - 1]!;
      break;
    case "KeyC":
      crtIndex = next(crtIndex, CRT_PRESET_NAMES.length, dir);
      break;
    case "KeyA":
      aspectIndex = next(aspectIndex, PIXEL_ASPECTS.length, dir);
      break;
    case "KeyP":
      if (fade.start(THEMES[next(themeIndex, THEMES.length, dir)]!, FADE_SECONDS)) {
        themeIndex = next(themeIndex, THEMES.length, dir);
      }
      break;
    case "KeyT":
      pattern = !pattern;
      break;
    case "KeyN":
      seed += 1;
      scene = new HarborScene(seed);
      break;
    case "KeyH":
      showHud = !showHud;
      hud.hidden = !showHud;
      break;
    case "Space":
      paused = !paused;
      e.preventDefault();
      break;
  }
});

let plan: FramePlan = planFrame({ scaleMode, pixelAspect: 1, crt: crt() }, VIRTUAL, output);
let pointer: { x: number; y: number } | null = null;
canvas.addEventListener("pointermove", (e) => {
  // Pointer events are in CSS pixels; the plan is in device pixels.
  const sx = canvas.width / canvas.clientWidth;
  const sy = canvas.height / canvas.clientHeight;
  pointer = screenToVirtual(plan.viewport, VIRTUAL, e.offsetX * sx, e.offsetY * sy);
});
canvas.addEventListener("pointerleave", () => (pointer = null));

let last = performance.now();
let acc = 0;
let hudTimer = 0;
let frameMs = 0;

function frame(now: number): void {
  const dt = Math.min(MAX_FRAME, (now - last) / 1000);
  last = now;
  if (!paused) {
    acc += dt;
    while (acc >= STEP) {
      scene.step(STEP);
      fade.step(STEP);
      acc -= STEP;
    }
  }

  if (canvas.width !== output.width || canvas.height !== output.height) {
    canvas.width = output.width;
    canvas.height = output.height;
  }

  const t0 = performance.now();
  if (pattern) renderTestPattern(surface);
  else scene.render(surface);
  scene.writePalette(palette, fade);
  plan = planFrame({ scaleMode, pixelAspect: PIXEL_ASPECTS[aspectIndex]!.value, crt: crt() }, VIRTUAL, output);
  presenter.upload(surface, palette);
  presenter.draw(plan, crt());
  frameMs += (performance.now() - t0 - frameMs) * 0.1;

  hudTimer -= dt;
  if (showHud && hudTimer <= 0) {
    hudTimer = 0.25;
    hud.textContent = [
      ...hudLines({
        plan,
        crtPreset: CRT_PRESET_NAMES[crtIndex]!,
        aspectLabel: PIXEL_ASPECTS[aspectIndex]!.label,
        theme: fade.to.name,
        pattern,
        paused,
        pointer,
        frameMs,
      }),
      "",
      "1 integer · 2 sharp · 3 fit · 4 stretch · C crt · A pixel aspect · P palette",
      "T test pattern · N new seed · Space pause · H hide (Shift reverses C/A/P)",
    ].join("\n");
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
