/**
 * A timed transition between two values, advanced by `step(dt)`.
 *
 * Used for palette fades (dusk → night): the caller resolves both palettes
 * and blends them by `mix`. A new fade can't start while one is running;
 * `start` returns false instead, so a mashed key can't make the screen pop
 * from a half-blended palette to a different one.
 */
export class Crossfade<T> {
  private _from: T;
  private _to: T;
  private elapsed = 0;
  private duration = 0;

  constructor(initial: T) {
    this._from = initial;
    this._to = initial;
  }

  get from(): T {
    return this._from;
  }

  get to(): T {
    return this._to;
  }

  get active(): boolean {
    return this.elapsed < this.duration;
  }

  /** Blend amount 0 (all `from`) to 1 (all `to`), smoothstep-eased. */
  get mix(): number {
    if (!this.active) return 1;
    const t = this.elapsed / this.duration;
    return t * t * (3 - 2 * t);
  }

  start(target: T, duration: number): boolean {
    if (!(duration >= 0) || !Number.isFinite(duration)) throw new RangeError(`fade duration must be ≥ 0, got ${duration}`);
    if (this.active) return false;
    // Outside a fade `from` and `to` are always equal, so a zero-length fade is a plain switch.
    this._from = duration === 0 ? target : this._to;
    this._to = target;
    this.elapsed = 0;
    this.duration = duration;
    return true;
  }

  step(dt: number): void {
    if (!(dt >= 0)) throw new RangeError(`dt must be ≥ 0, got ${dt}`);
    if (!this.active) return;
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    if (!this.active) this._from = this._to;
  }
}
