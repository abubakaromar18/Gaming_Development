/**
 * Per-level difficulty tables, following the arcade's published values.
 *
 * Speeds are fractions of the game's 100% speed (about 9.47 tiles/second in
 * the original). The scatter/chase schedule is a list of phase lengths that
 * alternate scatter, chase, scatter, ...; once it runs out, ghosts chase forever.
 */
import type { HouseGhost } from "./house";

export interface LevelSpec {
  readonly pacSpeed: number;
  readonly pacFrightSpeed: number;
  readonly ghostSpeed: number;
  readonly ghostTunnelSpeed: number;
  readonly ghostFrightSpeed: number;
  /** "Cruise Elroy": Blinky speeds up when this few dots remain. */
  readonly elroy1Dots: number;
  readonly elroy1Speed: number;
  readonly elroy2Dots: number;
  readonly elroy2Speed: number;
  /** Seconds ghosts stay blue after an energizer. 0 means they only reverse. */
  readonly frightSeconds: number;
  /** Seconds at the end of the fright period during which ghosts flash. */
  readonly frightWarningSeconds: number;
  readonly schedule: readonly number[];
  /** Dots each ghost must count before leaving the house. */
  readonly dotLimits: Readonly<Record<HouseGhost, number>>;
  /** Release the next ghost if Pac-Man goes this long without eating. */
  readonly houseIdleSeconds: number;
}

/** Index 0 is level 1. Levels past the end of the table use 0 (no fright). */
const FRIGHT_SECONDS = [6, 5, 4, 3, 2, 5, 2, 2, 1, 5, 2, 1, 1, 3, 1, 1, 0, 1];

const SCHEDULE_L1 = [7, 20, 7, 20, 5, 20, 5];
const SCHEDULE_L2_4 = [7, 20, 7, 20, 5, 1033, 1 / 60];
const SCHEDULE_L5 = [5, 20, 5, 20, 5, 1037, 1 / 60];

function elroyDots(level: number): number {
  if (level === 1) return 20;
  if (level === 2) return 30;
  if (level <= 5) return 40;
  if (level <= 8) return 50;
  if (level <= 11) return 60;
  if (level <= 14) return 80;
  if (level <= 18) return 100;
  return 120;
}

export function levelSpec(level: number): LevelSpec {
  if (!Number.isInteger(level) || level < 1) {
    throw new RangeError(`level must be an integer >= 1, got ${level}`);
  }
  const tier = level === 1 ? 0 : level <= 4 ? 1 : 2;
  const elroy1 = elroyDots(level);

  const speeds = [
    { pac: 0.8, pacFright: 0.9, ghost: 0.75, tunnel: 0.4, fright: 0.5, elroy1: 0.8, elroy2: 0.85 },
    { pac: 0.9, pacFright: 0.95, ghost: 0.85, tunnel: 0.45, fright: 0.55, elroy1: 0.9, elroy2: 0.95 },
    { pac: 1.0, pacFright: 1.0, ghost: 0.95, tunnel: 0.5, fright: 0.6, elroy1: 1.0, elroy2: 1.05 },
  ][tier]!;

  const frightSeconds = FRIGHT_SECONDS[level - 1] ?? 0;

  return {
    // From level 21 on, Pac-Man slows back down to 90%.
    pacSpeed: level >= 21 ? 0.9 : speeds.pac,
    pacFrightSpeed: speeds.pacFright,
    ghostSpeed: speeds.ghost,
    ghostTunnelSpeed: speeds.tunnel,
    ghostFrightSpeed: speeds.fright,
    elroy1Dots: elroy1,
    elroy1Speed: speeds.elroy1,
    elroy2Dots: elroy1 / 2,
    elroy2Speed: speeds.elroy2,
    frightSeconds,
    frightWarningSeconds: Math.min(2, frightSeconds / 2),
    schedule: [SCHEDULE_L1, SCHEDULE_L2_4, SCHEDULE_L5][tier]!,
    dotLimits: level === 1 ? { pinky: 0, inky: 30, clyde: 60 } : level === 2 ? { pinky: 0, inky: 0, clyde: 50 } : { pinky: 0, inky: 0, clyde: 0 },
    houseIdleSeconds: level <= 4 ? 4 : 3,
  };
}
