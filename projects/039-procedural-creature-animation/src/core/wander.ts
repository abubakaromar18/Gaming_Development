import { range, type Rng } from "./rng";
import { distance, vec, type Vec2 } from "./vec";

export interface Arena {
  readonly width: number;
  readonly height: number;
  /** Wander targets stay this far from the edges. */
  readonly margin: number;
}

export interface WanderOptions {
  /** Distance at which a target counts as reached. */
  readonly reachRadius: number;
  /** Give up on a target after this long, in case something blocks the way. */
  readonly patience: number;
  readonly restMin: number;
  readonly restMax: number;
}

export const DEFAULT_WANDER: WanderOptions = { reachRadius: 24, patience: 8, restMin: 0.4, restMax: 2.5 };

export function randomPoint(rng: Rng, arena: Arena): Vec2 {
  return vec(range(rng, arena.margin, arena.width - arena.margin), range(rng, arena.margin, arena.height - arena.margin));
}

/**
 * Autonomous behavior: walk to a random spot, pause, pick another. Pauses
 * matter for the animation, since that is when the gait planner tidies the
 * feet back under the body. All timing comes from `dt` and all choices from
 * the injected RNG, so a seed reproduces a whole afternoon in the terrarium.
 */
export class Wanderer {
  private target: Vec2;
  private timer: number;
  private resting = false;

  constructor(
    private readonly rng: Rng,
    private readonly arena: Arena,
    private readonly options: WanderOptions = DEFAULT_WANDER,
  ) {
    this.target = randomPoint(rng, arena);
    this.timer = options.patience;
  }

  /** The point to walk toward this tick, or null while resting. */
  next(position: Vec2, dt: number): Vec2 | null {
    this.timer -= dt;
    if (this.resting) {
      if (this.timer > 0) return null;
      this.resting = false;
      this.target = randomPoint(this.rng, this.arena);
      this.timer = this.options.patience;
    } else if (distance(position, this.target) < this.options.reachRadius || this.timer <= 0) {
      this.resting = true;
      this.timer = range(this.rng, this.options.restMin, this.options.restMax);
      return null;
    }
    return this.target;
  }
}
