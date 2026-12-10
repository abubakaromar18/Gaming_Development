/**
 * Fixed-timestep game loop ("Fix Your Timestep", Glenn Fiedler).
 *
 * Real frame time goes into an accumulator; the simulation is advanced in
 * constant `stepSeconds` slices while enough time has built up. The leftover
 * fraction of a step (`alpha`) is returned so the renderer can interpolate
 * between the previous and current simulation states.
 *
 * Time enters only through `advance()`; the loop never reads a clock, so it is
 * deterministic and trivially testable.
 */

export interface LoopOptions {
  /** Simulation rate in Hz (60 → steps of 1/60 s). */
  readonly hz: number;
  /**
   * Upper bound on real time consumed per frame. Prevents the "spiral of
   * death", where a slow frame demands more steps, which makes the next frame
   * slower still. Time beyond the clamp is dropped (the game slows briefly).
   */
  readonly maxFrameSeconds?: number;
}

export interface FrameResult {
  /** Fixed steps executed during this frame. */
  readonly steps: number;
  /** Interpolation factor in [0, 1) between the previous and current state. */
  readonly alpha: number;
  /** Real time discarded by the frame clamp. */
  readonly droppedSeconds: number;
}

export class FixedTimestepLoop {
  private accumulator = 0;
  readonly stepSeconds: number;
  private readonly maxFrameSeconds: number;

  constructor(options: LoopOptions, private readonly onStep: (dt: number) => void) {
    if (!Number.isFinite(options.hz) || options.hz <= 0) {
      throw new RangeError(`hz must be a positive number, got ${options.hz}`);
    }
    this.stepSeconds = 1 / options.hz;
    this.maxFrameSeconds = options.maxFrameSeconds ?? 0.25;
    if (!(this.maxFrameSeconds > 0)) throw new RangeError("maxFrameSeconds must be positive");
  }

  /** Feed the real time elapsed since the previous frame. */
  advance(frameSeconds: number): FrameResult {
    if (!Number.isFinite(frameSeconds) || frameSeconds < 0) {
      throw new RangeError(`invalid frame time: ${frameSeconds}`);
    }
    const clamped = Math.min(frameSeconds, this.maxFrameSeconds);
    this.accumulator += clamped;

    let steps = 0;
    const dt = this.stepSeconds;
    // The epsilon absorbs float drift (3 × 1/60 is not exactly 0.05).
    while (this.accumulator + 1e-9 >= dt) {
      this.onStep(dt);
      this.accumulator -= dt;
      steps++;
    }
    if (this.accumulator < 0) this.accumulator = 0;

    return { steps, alpha: this.accumulator / dt, droppedSeconds: frameSeconds - clamped };
  }
}
