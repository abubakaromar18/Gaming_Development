/**
 * The time math shared by tweens and timelines. Given a playhead position it
 * answers "which repeat are we on, and where inside it?" as a pure function,
 * so seeking to any moment is as cheap and exact as stepping there frame by
 * frame. Everything else in the library is built on `sampleTiming`.
 *
 *   |-- delay --|== cycle 0 ==|- gap -|== cycle 1 ==|- gap -|== cycle 2 ==|
 *                 duration    repeatDelay  (reversed if yoyo)
 */
export interface TimingOptions {
  /** Seconds for one pass from start to end. */
  duration: number;
  /** Seconds to wait before the first pass. */
  delay?: number;
  /** Extra passes after the first; `Infinity` loops forever. */
  repeat?: number;
  /** Play every odd pass backwards (ping-pong). */
  yoyo?: boolean;
  /** Seconds to hold at the end of a pass before the next one starts. */
  repeatDelay?: number;
}

export type Timing = Required<TimingOptions>;

export interface TimingSample {
  /** Has the playhead passed the initial delay? */
  started: boolean;
  /** Has the playhead reached the very end (never true for infinite repeats)? */
  finished: boolean;
  /** Zero-based pass index. */
  iteration: number;
  /** Linear progress through the current pass, 0..1, already flipped for yoyo. */
  progress: number;
}

function nonNegative(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number >= 0, got ${value}`);
  }
  return value;
}

/** Fills defaults and rejects impossible timings once, so sampling never has to. */
export function normalizeTiming(options: TimingOptions): Timing {
  const duration = nonNegative("duration", options.duration);
  const delay = nonNegative("delay", options.delay ?? 0);
  const repeatDelay = nonNegative("repeatDelay", options.repeatDelay ?? 0);
  const repeat = options.repeat ?? 0;
  if (repeat !== Infinity && (!Number.isInteger(repeat) || repeat < 0)) {
    throw new RangeError(`repeat must be a non-negative integer or Infinity, got ${repeat}`);
  }
  if (repeat === Infinity && duration + repeatDelay === 0) {
    throw new RangeError("an infinitely repeating timing needs duration + repeatDelay > 0");
  }
  return { duration, delay, repeat, yoyo: options.yoyo ?? false, repeatDelay };
}

/** Delay plus every pass and every gap between passes. */
export function totalDuration(timing: Timing): number {
  if (timing.repeat === Infinity) return Infinity;
  return timing.delay + (timing.repeat + 1) * timing.duration + timing.repeat * timing.repeatDelay;
}

const isReversed = (timing: Timing, iteration: number) => timing.yoyo && iteration % 2 === 1;

/** Where is the playhead at absolute `time` (seconds since the timing began)? */
export function sampleTiming(timing: Timing, time: number): TimingSample {
  if (Number.isNaN(time)) throw new RangeError("time must not be NaN");
  if (time < timing.delay) return { started: false, finished: false, iteration: 0, progress: 0 };

  const total = totalDuration(timing);
  if (time >= total) {
    // Snap exactly to the final frame. Without this, float error at the end
    // of a long loop could leave a value at 0.9999 instead of its target.
    const iteration = timing.repeat;
    return { started: true, finished: true, iteration, progress: isReversed(timing, iteration) ? 0 : 1 };
  }

  const elapsed = time - timing.delay;
  const cycle = timing.duration + timing.repeatDelay;
  const iteration = Math.floor(elapsed / cycle);
  const intoCycle = elapsed - iteration * cycle;
  // During the repeatDelay gap the pass is complete, so hold at its end.
  const linear = timing.duration === 0 || intoCycle >= timing.duration ? 1 : intoCycle / timing.duration;
  return {
    started: true,
    finished: false,
    iteration,
    progress: isReversed(timing, iteration) ? 1 - linear : linear,
  };
}
