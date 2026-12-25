import { add, fromAngle, type Vec2 } from "./vec";
import type { Edge } from "./ribbon";

export interface SwingConfig {
  /** Distance from the pivot (the wielder's hand) to where the blade's trail starts. */
  readonly innerRadius: number;
  /** Distance from the pivot to the blade tip. */
  readonly outerRadius: number;
  /** Radians swept by one swing. */
  readonly arc: number;
  /** Seconds one swing takes. */
  readonly duration: number;
}

/** Fast start, soft finish: most of the arc happens early, which is what sells the impact. */
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/**
 * A blade rotating around a pivot. Each swing sweeps `arc` radians, and the
 * next one swings back the other way, like a light-attack combo.
 */
export class SwordSwing {
  private from: number;
  private to: number;
  private elapsed = 0;
  private direction = 1;
  private active = false;

  constructor(
    readonly config: SwingConfig,
    private angleNow: number,
  ) {
    if (!(config.outerRadius > config.innerRadius && config.innerRadius >= 0)) {
      throw new RangeError("swing needs 0 <= innerRadius < outerRadius");
    }
    if (!(config.duration > 0)) throw new RangeError(`swing duration must be > 0, got ${config.duration}`);
    this.from = angleNow;
    this.to = angleNow;
  }

  get angle(): number {
    return this.angleNow;
  }

  get swinging(): boolean {
    return this.active;
  }

  /** Start a swing. Returns false (and changes nothing) if one is already in progress. */
  start(): boolean {
    if (this.active) return false;
    this.from = this.angleNow;
    this.to = this.angleNow + this.config.arc * this.direction;
    this.direction = -this.direction;
    this.elapsed = 0;
    this.active = true;
    return true;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.config.duration);
    this.angleNow = this.from + (this.to - this.from) * easeOutCubic(t);
    if (t >= 1) this.active = false;
  }

  /** The swept edge in world space for a wielder at `pivot`. */
  edge(pivot: Vec2): Edge {
    return {
      a: add(pivot, fromAngle(this.angleNow, this.config.innerRadius)),
      b: add(pivot, fromAngle(this.angleNow, this.config.outerRadius)),
    };
  }
}
