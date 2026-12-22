import {
  IndexedSurface,
  Rng,
  bayer4,
  cycleColors,
  lerpColors,
  lerpRgb,
  quantizeToRamp,
  silhouetteSwap,
  swapTable,
  validateCycles,
  type Crossfade,
  type CycleRange,
  type PaletteImage,
  type Rgb,
  type Size,
  type SwapTable,
} from "../core";
import { ridgeline } from "./terrain";
import { C, COLOR_COUNT, type Theme } from "./themes";

export const VIRTUAL: Size = { width: 320, height: 180 };
export const HORIZON = 118;

/**
 * Animated with colour cycling only: no pixel is redrawn to make these move.
 * The water flows, the lighthouse lamp blinks and the stars twinkle.
 */
export const CYCLES: readonly CycleRange[] = [
  { start: C.STAR, end: C.STAR_DIM, rate: 0.8 },
  { start: C.WATER0, end: C.WATER3, rate: 2.5, blend: true },
  { start: C.LAMP_ON, end: C.LAMP_OFF, rate: 1.2 },
];
validateCycles(CYCLES, COLOR_COUNT);

const BOAT = IndexedSurface.fromRows(
  [
    ".....m.....",
    "....sms....",
    "...ssmss...",
    "..sssmsss..",
    ".ssssmssss.",
    ".....m.....",
    "hhhhhhhhhhh",
    ".hhhhhhhhh.",
    "..hhhhhhh..",
  ],
  { m: C.WOOD, s: C.SAIL, h: C.HULL },
);

/** One sprite, three boats: a swap table repaints the hull of each. */
const HULLS: readonly SwapTable[] = [C.HULL_RED, C.HULL_BLUE, C.HULL_GREEN].map((to) => swapTable([[C.HULL, to]]));
const REFLECT = silhouetteSwap(C.REFLECTION);

const MOON = { x: 62, y: 34, radius: 8, halo: 17 } as const;

interface Star {
  readonly x: number;
  readonly y: number;
  readonly index: number;
}

interface Boat {
  x: number;
  readonly lane: number;
  readonly speed: number;
  readonly bobPhase: number;
  readonly swap: SwapTable;
}

/**
 * A small harbour at 320×180, drawn in palette indices.
 *
 * `step(dt)` advances time; `render` writes indices; `writePalette` writes a
 * palette per scanline for the current time and theme fade. Everything random
 * comes from the seed, so a seed and a sequence of steps give identical frames.
 */
export class HarborScene {
  private time = 0;
  private readonly stars: Star[] = [];
  private readonly farHills: Int16Array;
  private readonly nearHills: Int16Array;
  private readonly waveShift: Int16Array;
  private readonly boats: Boat[];

  constructor(seed: number) {
    const rng = new Rng(seed);
    const { width, height } = VIRTUAL;
    this.farHills = Int16Array.from(ridgeline(width, rng, 0.55), (v) => Math.round(HORIZON - 14 - v * 30));
    this.nearHills = Int16Array.from(ridgeline(width, rng, 0.5), (v) => Math.round(HORIZON - 3 - v * 16));
    this.waveShift = Int16Array.from({ length: height }, () => rng.int(0, 64));
    while (this.stars.length < 70) {
      const x = rng.int(0, width);
      const y = rng.int(0, HORIZON - 24);
      if (Math.hypot(x - MOON.x, y - MOON.y) < MOON.halo + 2) continue;
      this.stars.push({ x, y, index: rng.next() < 0.5 ? C.STAR : C.STAR_DIM });
    }
    this.boats = HULLS.map((swap, lane) => ({
      x: rng.range(0, width),
      lane,
      speed: rng.range(5, 12) * (lane % 2 === 0 ? 1 : -1),
      bobPhase: rng.range(0, Math.PI * 2),
      swap,
    }));
  }

  get elapsed(): number {
    return this.time;
  }

  step(dt: number): void {
    if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError(`dt must be a finite number ≥ 0, got ${dt}`);
    this.time += dt;
    const span = VIRTUAL.width + BOAT.width * 2;
    for (const b of this.boats) {
      // Positions stay fractional; only drawing rounds, so slow boats still move smoothly over time.
      b.x = ((((b.x + BOAT.width + b.speed * dt) % span) + span) % span) - BOAT.width;
    }
  }

  render(target: IndexedSurface): void {
    if (target.width !== VIRTUAL.width || target.height !== VIRTUAL.height) {
      throw new RangeError(`harbor renders at ${VIRTUAL.width}×${VIRTUAL.height}, got ${target.width}×${target.height}`);
    }
    target.fillRect(0, 0, VIRTUAL.width, HORIZON, C.SKY);
    for (const s of this.stars) target.set(s.x, s.y, s.index);
    this.drawMoon(target);
    this.drawHills(target, this.farHills, C.FAR_HILLS);
    this.drawHills(target, this.nearHills, C.NEAR_HILLS);
    this.drawWater(target);
    this.drawBoats(target);
    this.drawPier(target);
    this.drawLighthouse(target);
  }

  /**
   * Fills one palette row per scanline. Above the horizon the single SKY index
   * becomes a gradient; below it the water colours fade toward the sky colour
   * near the horizon, as reflected light does. During a fade both themes are
   * resolved and blended row by row.
   */
  writePalette(image: PaletteImage, fade: Crossfade<Theme>): void {
    if (image.height !== VIRTUAL.height) throw new RangeError(`palette image must be ${VIRTUAL.height} rows`);
    const from = cycleColors(fade.from.colors, CYCLES, this.time);
    const to = fade.active ? cycleColors(fade.to.colors, CYCLES, this.time) : from;
    for (let y = 0; y < VIRTUAL.height; y++) {
      const a = resolveLine(fade.from, from, y);
      image.setRow(y, fade.active ? lerpColors(a, resolveLine(fade.to, to, y), fade.mix) : a);
    }
  }

  private drawMoon(target: IndexedSurface): void {
    for (let y = MOON.y - MOON.halo; y <= MOON.y + MOON.halo; y++) {
      for (let x = MOON.x - MOON.halo; x <= MOON.x + MOON.halo; x++) {
        const d = Math.hypot(x - MOON.x, y - MOON.y);
        if (d > MOON.halo || d <= MOON.radius) continue;
        // Glow strength falls off with distance; ordered dithering turns it into a two-colour pattern.
        const glow = 1 - (d - MOON.radius) / (MOON.halo - MOON.radius);
        if (glow * glow > bayer4(x, y)) target.set(x, y, C.MOON_HALO);
      }
    }
    target.fillCircle(MOON.x, MOON.y, MOON.radius, C.MOON);
  }

  private drawHills(target: IndexedSurface, tops: Int16Array, index: number): void {
    tops.forEach((top, x) => target.fillRect(x, top, 1, HORIZON - top, index));
  }

  private drawWater(target: IndexedSurface): void {
    const { width, height } = VIRTUAL;
    for (let y = HORIZON; y < height; y++) {
      // Wave streaks get longer toward the viewer, a cheap perspective cue.
      const depth = (y - HORIZON) / (height - HORIZON);
      const streak = 3 + Math.floor(depth * 9);
      const shift = this.waveShift[y]!;
      for (let x = 0; x < width; x++) {
        target.set(x, y, C.WATER0 + (Math.floor((x + shift) / streak) & 3));
      }
    }
  }

  private drawBoats(target: IndexedSurface): void {
    for (const b of this.boats) {
      const bob = Math.round(Math.sin(this.time * 1.7 + b.bobPhase));
      const waterline = HORIZON + 22 + b.lane * 15 + bob;
      const top = waterline - BOAT.height;
      const flipX = b.speed < 0;
      target.blit(BOAT, b.x, waterline, { flipX, flipY: true, swap: REFLECT });
      target.blit(BOAT, b.x, top, { flipX, swap: b.swap });
    }
  }

  private drawPier(target: IndexedSurface): void {
    const deck = HORIZON + 6;
    for (let x = 4; x < 76; x += 12) target.fillRect(x, deck + 3, 2, 12, C.WOOD);
    target.fillRect(0, deck, 80, 3, C.WOOD);
    for (let x = 0; x < 80; x += 4) target.set(x, deck, C.STONE);
  }

  private drawLighthouse(target: IndexedSurface): void {
    target.fillRect(246, HORIZON - 6, 58, 12, C.STONE);
    target.fillCircle(256, HORIZON + 2, 7, C.STONE);
    target.fillCircle(292, HORIZON + 3, 8, C.STONE);
    const top = 62;
    for (let y = top; y < HORIZON - 6; y++) {
      // Stripes every 8 rows; the tower tapers by one pixel per side every 14 rows.
      const inset = Math.floor((HORIZON - 6 - y) / 14);
      const band = Math.floor((y - top) / 8) % 2 === 0 ? C.TOWER_RED : C.TOWER_WHITE;
      target.fillRect(266 + inset, y, 16 - inset * 2, 1, band);
    }
    target.set(273, 80, C.WINDOW);
    target.set(274, 96, C.WINDOW);
    target.fillRect(263, top - 4, 22, 4, C.STONE);
    target.fillRect(268, top - 12, 12, 8, C.LAMP_ON);
    for (let x = 268; x < 280; x += 4) target.fillRect(x, top - 12, 1, 8, C.STONE);
    for (let i = 0; i < 5; i++) target.fillRect(266 + i, top - 13 - i, 16 - i * 2, 1, C.TOWER_RED);
  }
}

/** One scanline's palette for a theme, given its already-cycled colours. */
function resolveLine(theme: Theme, cycled: readonly Rgb[], y: number): Rgb[] {
  const line = cycled.slice();
  if (y < HORIZON) {
    line[C.SKY] = lerpRgb(theme.skyTop, theme.skyHorizon, (y / (HORIZON - 1)) ** 1.6);
  } else {
    const nearHorizon = (1 - (y - HORIZON) / (VIRTUAL.height - HORIZON)) ** 2 * 0.35;
    for (const i of [C.WATER0, C.WATER1, C.WATER2, C.WATER3, C.REFLECTION]) {
      line[i] = lerpRgb(line[i]!, theme.skyHorizon, nearHorizon);
    }
  }
  return theme.ramp ? quantizeToRamp(line, theme.ramp) : line;
}
