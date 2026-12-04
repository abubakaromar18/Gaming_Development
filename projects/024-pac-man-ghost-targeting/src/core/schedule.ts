/**
 * The global scatter/chase timer.
 *
 * Ghosts don't chase all the time: they periodically "scatter" to their home
 * corners, which gives the player breathing room. Every mode change makes all
 * roaming ghosts reverse, the player's cue that something changed.
 *
 * The timer is plain data so it can be serialized with the rest of the game
 * state; the functions below are the only code that interprets it.
 */
export type GhostMode = "scatter" | "chase";

export interface ScheduleState {
  /** Index into the phase list; even = scatter, odd = chase. */
  phase: number;
  /** Seconds spent in the current phase. */
  elapsed: number;
}

export function createSchedule(): ScheduleState {
  return { phase: 0, elapsed: 0 };
}

export function scheduleMode(state: ScheduleState): GhostMode {
  return state.phase % 2 === 0 ? "scatter" : "chase";
}

/** Seconds left in the current phase, or Infinity once the schedule has run out. */
export function phaseRemaining(state: ScheduleState, phases: readonly number[]): number {
  const length = phases[state.phase];
  return length === undefined ? Infinity : length - state.elapsed;
}

/**
 * Advance the timer and return how many mode changes happened during `dt`.
 * A large `dt` can cross several boundaries (the arcade's 1/60 s scatter
 * phase on later levels is shorter than a typical frame), and callers need
 * the count, not just "changed": two flips in one step cancel out.
 */
export function advanceSchedule(state: ScheduleState, phases: readonly number[], dt: number): number {
  if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError(`dt must be a finite number >= 0, got ${dt}`);
  let flips = 0;
  let remaining = dt;
  for (;;) {
    const length = phases[state.phase];
    if (length === undefined) return flips; // final chase phase lasts forever
    const left = length - state.elapsed;
    if (remaining < left) {
      state.elapsed += remaining;
      return flips;
    }
    remaining -= left;
    state.phase += 1;
    state.elapsed = 0;
    flips += 1;
  }
}
