import { WAX_RAMP } from "./color";
import type { Ball } from "./field";
import type { Rng } from "./rng";

/**
 * A lava lamp: wax blobs in a tank, heated at the bottom and cooled at the
 * top. Warm wax is lighter than the liquid and rises; at the top it cools,
 * grows heavier and sinks. Because temperature only changes at the ends,
 * blobs keep circulating (a relaxation oscillator), and they meet, merge and split visually as
 * their fields overlap. The simulation only moves points; the metaball field
 * is what turns overlapping points into one liquid shape.
 *
 * World units, y pointing down. Time comes in through `step(dt)` and all
 * randomness through the injected Rng.
 */

export interface LampConfig {
  readonly width: number;
  readonly height: number;
  readonly minRadius: number;
  readonly maxRadius: number;
  /** Fraction of the height, at each end, where the heater warms wax and the cap cools it. */
  readonly zoneDepth: number;
  /** Rate (1/s) at which wax in the heater zone approaches full heat. */
  readonly heating: number;
  /** Rate (1/s) at which wax in the cap zone cools to nothing. */
  readonly cooling: number;
  /** Upward acceleration per unit of temperature above neutral (0.5). */
  readonly buoyancy: number;
  /** Velocity decay rate (1/s) from the liquid's viscosity. */
  readonly drag: number;
  /** Random sideways acceleration, so blobs don't stack into perfect columns. */
  readonly wobble: number;
  /** Stiffness pushing deeply overlapping blobs apart, so they jostle instead of fusing into one point. */
  readonly repulsion: number;
  /** Fraction of speed kept when bouncing off the glass. */
  readonly restitution: number;
  readonly stirStrength: number;
  readonly stirRadius: number;
}

export const DEFAULT_LAMP: LampConfig = {
  width: 16,
  height: 9,
  minRadius: 0.45,
  maxRadius: 1.05,
  zoneDepth: 0.25,
  heating: 0.9,
  cooling: 0.9,
  buoyancy: 2.6,
  drag: 0.9,
  wobble: 1.2,
  repulsion: 6,
  restitution: 0.4,
  stirStrength: 18,
  stirRadius: 3,
};

/** Up to this many blobs keep full size; beyond it they shrink so the lamp isn't one solid mass. */
export const FULL_SIZE_BLOBS = 48;

/**
 * Lamp settings for `count` blobs: radii scale with 1/√count past
 * FULL_SIZE_BLOBS, keeping the total wax area roughly constant.
 */
export function lampConfigFor(count: number, base: LampConfig = DEFAULT_LAMP): LampConfig {
  if (!(count > 0)) throw new RangeError(`count must be positive, got ${count}`);
  const scale = Math.min(1, Math.sqrt(FULL_SIZE_BLOBS / count));
  return { ...base, minRadius: base.minRadius * scale, maxRadius: base.maxRadius * scale };
}

export interface Blob {
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly radius: number;
  /** 0 = as cold as the top of the lamp, 1 = as hot as the heater. */
  temperature: number;
}

/** Pointer interaction: positive strength pulls blobs in, negative pushes them away. */
export interface Stir {
  readonly x: number;
  readonly y: number;
  readonly strength: number;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Blobs overlap freely until their centres are this fraction of (rᵢ + rⱼ) apart. */
const PERSONAL_SPACE = 0.55;

export class LavaLamp {
  readonly config: LampConfig;
  private readonly rng: Rng;
  private readonly list: Blob[] = [];

  constructor(config: LampConfig, count: number, rng: Rng) {
    if (!(config.width > 0 && config.height > 0)) throw new RangeError("lamp must have a positive size");
    if (!(config.minRadius > 0 && config.maxRadius >= config.minRadius)) throw new RangeError("need 0 < minRadius ≤ maxRadius");
    if (2 * config.maxRadius > Math.min(config.width, config.height)) throw new RangeError("blobs must fit inside the lamp");
    this.config = config;
    this.rng = rng;
    this.setCount(count);
  }

  /** A lamp in an exact starting state: for scripted scenes, saved games and tests. */
  static withBlobs(config: LampConfig, blobs: readonly Blob[], rng: Rng): LavaLamp {
    const lamp = new LavaLamp(config, 0, rng);
    for (const b of blobs) {
      if (!(b.radius > 0) || ![b.x, b.y, b.vx, b.vy, b.temperature].every(Number.isFinite)) throw new RangeError("invalid blob");
      lamp.list.push({ ...b });
    }
    return lamp;
  }

  get blobs(): readonly Readonly<Blob>[] {
    return this.list;
  }

  /** Adds blobs at random places (seeded) or removes the newest ones. */
  setCount(count: number): void {
    if (!Number.isInteger(count) || count < 0) throw new RangeError(`count must be a non-negative integer, got ${count}`);
    const { width, height, minRadius, maxRadius } = this.config;
    while (this.list.length > count) this.list.pop();
    while (this.list.length < count) {
      const radius = this.rng.range(minRadius, maxRadius);
      const y = this.rng.range(radius, height - radius);
      this.list.push({
        x: this.rng.range(radius, width - radius),
        y,
        vx: 0,
        vy: 0,
        radius,
        temperature: y / height,
      });
    }
  }

  step(dt: number, stir?: Stir): void {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError(`dt must be a finite, non-negative number, got ${dt}`);
    if (dt === 0) return;
    const c = this.config;
    const damping = Math.exp(-c.drag * dt);

    for (const b of this.list) {
      // Heat only changes near the two ends; the middle of the lamp insulates.
      // Wax therefore leaves the heater still warm and the cap still cold,
      // which is what keeps it cycling instead of settling halfway up.
      const depth = b.y / c.height;
      const heat = clamp01((depth - (1 - c.zoneDepth)) / c.zoneDepth);
      const cool = clamp01((c.zoneDepth - depth) / c.zoneDepth);
      b.temperature += (1 - b.temperature) * (1 - Math.exp(-c.heating * heat * dt));
      b.temperature -= b.temperature * (1 - Math.exp(-c.cooling * cool * dt));
      let ax = this.rng.range(-1, 1) * c.wobble;
      let ay = -(b.temperature - 0.5) * c.buoyancy;
      if (stir) {
        const dx = stir.x - b.x;
        const dy = stir.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-6 && d < c.stirRadius) {
          const f = (stir.strength * c.stirStrength * (1 - d / c.stirRadius)) / d;
          ax += dx * f;
          ay += dy * f;
        }
      }
      b.vx = (b.vx + ax * dt) * damping;
      b.vy = (b.vy + ay * dt) * damping;
    }

    this.separate(dt);

    for (const b of this.list) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < b.radius) [b.x, b.vx] = [b.radius, Math.abs(b.vx) * c.restitution];
      if (b.x > c.width - b.radius) [b.x, b.vx] = [c.width - b.radius, -Math.abs(b.vx) * c.restitution];
      if (b.y < b.radius) [b.y, b.vy] = [b.radius, Math.abs(b.vy) * c.restitution];
      if (b.y > c.height - b.radius) [b.y, b.vy] = [c.height - b.radius, -Math.abs(b.vy) * c.restitution];
    }
  }

  /** Soft pairwise push for blobs closer than their personal space: O(n²), fine for a few hundred blobs. */
  private separate(dt: number): void {
    const k = this.config.repulsion * dt;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i]!;
      for (let j = i + 1; j < this.list.length; j++) {
        const b = this.list[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = PERSONAL_SPACE * (a.radius + b.radius);
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 1e-12) continue;
        const d = Math.sqrt(d2);
        const push = (k * (min - d)) / d;
        a.vx -= dx * push;
        a.vy -= dy * push;
        b.vx += dx * push;
        b.vy += dy * push;
      }
    }
  }

  /** The blobs as metaballs, coloured by temperature. */
  toBalls(): Ball[] {
    return this.list.map((b) => ({ x: b.x, y: b.y, radius: b.radius, weight: 1, color: WAX_RAMP.at(b.temperature) }));
  }
}
