/**
 * Fixed-timestep accumulator (see project 001). The lamp steps at a constant
 * rate whatever the display does, so a given seed always plays out the same
 * way, and a slow frame can't blow up the integrator.
 */
export class FixedStepper {
  private accumulator = 0;

  constructor(
    readonly step: number,
    /** Steps allowed per frame; anything beyond is dropped rather than spiralling. */
    readonly maxSteps = 8,
  ) {
    if (!(step > 0) || !Number.isFinite(step)) throw new RangeError(`step must be positive, got ${step}`);
    if (!Number.isInteger(maxSteps) || maxSteps < 1) throw new RangeError(`maxSteps must be a positive integer, got ${maxSteps}`);
  }

  /** Adds frame time and runs `tick` once per whole step; returns how many ran. */
  advance(frameDt: number, tick: (dt: number) => void): number {
    if (!Number.isFinite(frameDt) || frameDt < 0) throw new RangeError(`frameDt must be a finite, non-negative number, got ${frameDt}`);
    this.accumulator += frameDt;
    let steps = 0;
    while (this.accumulator >= this.step && steps < this.maxSteps) {
      tick(this.step);
      this.accumulator -= this.step;
      steps++;
    }
    if (steps === this.maxSteps) this.accumulator = Math.min(this.accumulator, this.step);
    return steps;
  }
}
