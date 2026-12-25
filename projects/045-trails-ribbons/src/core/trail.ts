import { RingBuffer } from "./ring";
import { clamp } from "./vec";

/**
 * A trail is a history of where an emitter has been: time-stamped samples,
 * oldest first. It knows nothing about drawing; the ribbon builder turns
 * its samples into triangles.
 */
export interface TrailConfig {
  /** Seconds a sample stays alive. The tail is wherever the emitter was this long ago. */
  readonly lifetime: number;
  /** World distance the emitter must travel before a new sample is committed. */
  readonly minSpacing: number;
  /** Hard cap on stored samples; the oldest are dropped first. */
  readonly maxSamples: number;
}

export interface Stamped<P> {
  readonly value: P;
  readonly time: number;
}

/** A sample paired with its normalized age: 0 at the head (just emitted), 1 when it expires. */
export interface LifePoint<P> {
  readonly value: P;
  readonly life: number;
}

/** How far apart two samples are, used to decide when to commit a new one. */
export type Metric<P> = (a: P, b: P) => number;

export function validateTrailConfig(config: TrailConfig): void {
  if (!(config.lifetime > 0)) throw new RangeError(`lifetime must be > 0, got ${config.lifetime}`);
  if (!(config.minSpacing >= 0)) throw new RangeError(`minSpacing must be >= 0, got ${config.minSpacing}`);
  if (!Number.isInteger(config.maxSamples) || config.maxSamples < 2) {
    throw new RangeError(`maxSamples must be an integer >= 2, got ${config.maxSamples}`);
  }
}

export class Trail<P> {
  private readonly samples: RingBuffer<Stamped<P>>;

  constructor(
    readonly config: TrailConfig,
    private readonly metric: Metric<P>,
  ) {
    validateTrailConfig(config);
    this.samples = new RingBuffer(config.maxSamples);
  }

  get length(): number {
    return this.samples.length;
  }

  get isEmpty(): boolean {
    return this.samples.length === 0;
  }

  /**
   * Record the emitter at `value`. The newest sample is a "live head" that
   * always tracks the emitter exactly. Once the emitter gets `minSpacing` away
   * from the last committed sample, the head is frozen where it was (a real
   * past position) and a new head starts at the emitter. That keeps the head
   * glued to the object while bounding how many samples a slow-moving emitter
   * generates.
   */
  emit(value: P, time: number): void {
    const newest = this.samples.at(-1);
    if (newest && time < newest.time) {
      throw new RangeError(`trail time went backwards: ${time} < ${newest.time}`);
    }
    const committed = this.samples.at(-2);
    const sample = { value, time };
    if (committed && this.metric(committed.value, value) < this.config.minSpacing) {
      this.samples.replaceLast(sample);
    } else {
      this.samples.push(sample);
    }
  }

  /**
   * Drop samples older than the lifetime. Because ribbon alpha reaches zero at
   * life 1, a sample is already invisible when it is removed, so the tail
   * shrinks without visibly popping.
   */
  prune(now: number): void {
    while (this.samples.length > 0 && now - this.samples.at(0)!.time >= this.config.lifetime) {
      this.samples.shift();
    }
  }

  clear(): void {
    this.samples.clear();
  }

  /** Samples oldest-first with their normalized age at `now`. */
  points(now: number): LifePoint<P>[] {
    const out: LifePoint<P>[] = [];
    for (const s of this.samples) {
      out.push({ value: s.value, life: clamp((now - s.time) / this.config.lifetime, 0, 1) });
    }
    return out;
  }
}
