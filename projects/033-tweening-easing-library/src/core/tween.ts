import { linear, type Easing } from "./easing";
import { normalizeTiming, sampleTiming, totalDuration, type Timing, type TimingOptions } from "./timing";

/**
 * Anything that can be placed on a timeline or driven by the engine. The
 * contract is deliberately tiny: report a length, and draw yourself at an
 * absolute time. `render` must be idempotent (rendering t twice is the same
 * as once) and must accept any time, including negative or past-the-end.
 * Because it's a *seek*, not a *step*, no state drifts between frames and
 * scrubbing backwards works for free.
 */
export interface Playable {
  readonly totalDuration: number;
  render(time: number): void;
}

/** The keys of `T` whose values are numbers: the only ones a tween can drive. */
export type NumericKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T] & string;
export type NumericProps<T> = Partial<Record<NumericKeys<T>, number>>;

export interface TweenOptions<T> extends TimingOptions {
  ease?: Easing;
  /**
   * Explicit start values. Any property left out is read from the target the
   * first time the tween starts (after its delay), not when it is created.
   */
  from?: NumericProps<T>;
  onStart?: () => void;
  /** Called after every render that moved the target, with eased progress. */
  onUpdate?: (target: T, progress: number) => void;
  onRepeat?: (iteration: number) => void;
  onComplete?: () => void;
}

function readNumber(target: object, key: string): number {
  const value: unknown = (target as Record<string, unknown>)[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`tween target property "${key}" must be a finite number, got ${String(value)}`);
  }
  return value;
}

function checkedValues(values: object, label: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const [key, value] of Object.entries(values)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new TypeError(`tween ${label} value for "${key}" must be a finite number, got ${String(value)}`);
    }
    map.set(key, value);
  }
  return map;
}

/**
 * Interpolates numeric properties of one target object from their start
 * values to `to` over time. It writes straight into the target, which is the
 * usual game-engine shape: the sprite, camera, or UI node *is* the state.
 */
export class Tween<T extends object> implements Playable {
  readonly target: T;
  private readonly to: Map<string, number>;
  private readonly explicitFrom: Map<string, number>;
  /** Start values, captured lazily when the tween first starts. */
  private from: Map<string, number> | null = null;
  private readonly timing: Timing;
  private readonly ease: Easing;
  private readonly options: TweenOptions<T>;
  private wasStarted = false;
  private wasFinished = false;
  private lastIteration = 0;

  constructor(target: T, to: NumericProps<T>, options: TweenOptions<T>) {
    this.target = target;
    this.to = checkedValues(to, "target");
    if (this.to.size === 0) throw new RangeError("a tween needs at least one property to animate");
    this.explicitFrom = checkedValues(options.from ?? {}, "from");
    for (const key of this.explicitFrom.keys()) {
      if (!this.to.has(key)) throw new RangeError(`"from" has "${key}" but the tween does not animate it`);
    }
    // Fail at creation, where the stack trace points at the caller, rather
    // than on some later frame.
    for (const key of this.to.keys()) readNumber(target, key);
    this.timing = normalizeTiming(options);
    this.ease = options.ease ?? linear;
    this.options = options;
  }

  get totalDuration(): number {
    return totalDuration(this.timing);
  }

  /** Property names this tween still controls. */
  get properties(): readonly string[] {
    return [...this.to.keys()];
  }

  /**
   * Stops driving `keys`, returning how many properties remain. The engine
   * uses this for auto-overwrite: a newer tween on the same property wins.
   */
  release(keys: Iterable<string>): number {
    for (const key of keys) {
      this.to.delete(key);
      this.from?.delete(key);
    }
    return this.to.size;
  }

  render(time: number): void {
    const sample = sampleTiming(this.timing, time);
    if (!sample.started) {
      // Rewound to before the start: restore the starting pose if we have
      // one (a timeline scrubbing backwards relies on this).
      if (this.from) this.apply(this.from, 0);
      this.wasStarted = false;
      this.wasFinished = false;
      this.lastIteration = 0;
      return;
    }

    const from = this.from ?? this.captureFrom();
    if (!this.wasStarted) this.options.onStart?.();
    if (sample.iteration > this.lastIteration) this.options.onRepeat?.(sample.iteration);

    const eased = this.ease(sample.progress);
    this.apply(from, eased);
    this.options.onUpdate?.(this.target, eased);

    if (sample.finished && !this.wasFinished) this.options.onComplete?.();
    this.wasStarted = true;
    this.wasFinished = sample.finished;
    this.lastIteration = sample.iteration;
  }

  private captureFrom(): Map<string, number> {
    const from = new Map<string, number>();
    for (const key of this.to.keys()) from.set(key, this.explicitFrom.get(key) ?? readNumber(this.target, key));
    this.from = from;
    return from;
  }

  private apply(from: Map<string, number>, eased: number): void {
    const target = this.target as Record<string, number>;
    for (const [key, end] of this.to) {
      const start = from.get(key) ?? end;
      // This lerp form lands on `end` exactly at eased = 1; the shorter
      // `start + (end - start) * eased` can be off by one ulp.
      target[key] = start * (1 - eased) + end * eased;
    }
  }
}
