/**
 * Ghost-house release rules.
 *
 * Pinky, Inky and Clyde wait in the house and leave one at a time, in that
 * order. Only the first ghost still waiting counts dots; it leaves when its
 * count reaches the level's limit. After Pac-Man loses a life the personal
 * counters are suspended and a shared counter releases ghosts at 7, 17 and
 * 32 dots instead. Independently, if Pac-Man stops eating for a few seconds,
 * the next ghost is pushed out anyway so the player can't camp.
 */
export type HouseGhost = "pinky" | "inky" | "clyde";
export const HOUSE_ORDER: readonly HouseGhost[] = ["pinky", "inky", "clyde"];

const GLOBAL_LIMITS: Readonly<Record<HouseGhost, number>> = { pinky: 7, inky: 17, clyde: 32 };

export interface HouseState {
  personal: Record<HouseGhost, number>;
  /** Shared counter used after a death; null while personal counters apply. */
  global: number | null;
  /** Seconds since Pac-Man last ate a dot. */
  idle: number;
}

export function createHouse(): HouseState {
  return { personal: { pinky: 0, inky: 0, clyde: 0 }, global: null, idle: 0 };
}

/** Switch to the shared counter, as the arcade does after a life is lost. */
export function useGlobalCounter(house: HouseState): void {
  house.global = 0;
  house.idle = 0;
}

/** `waiting` lists the ghosts still inside, in HOUSE_ORDER. */
export function recordDot(house: HouseState, waiting: readonly HouseGhost[]): void {
  house.idle = 0;
  if (house.global !== null) {
    house.global += 1;
    return;
  }
  const first = waiting[0];
  if (first) house.personal[first] += 1;
}

export function tickIdle(house: HouseState, dt: number): void {
  house.idle += dt;
}

/** Decide whether the first waiting ghost leaves now. Mutates counters it consumes. */
export function nextRelease(
  house: HouseState,
  waiting: readonly HouseGhost[],
  limits: Readonly<Record<HouseGhost, number>>,
  idleSeconds: number,
): HouseGhost | null {
  const first = waiting[0];
  if (!first) return null;

  if (house.idle >= idleSeconds) {
    house.idle = 0;
    return first;
  }
  if (house.global !== null) {
    if (house.global < GLOBAL_LIMITS[first]) return null;
    // Once Clyde is released by the shared counter, personal counters resume.
    if (first === "clyde") house.global = null;
    return first;
  }
  return house.personal[first] >= limits[first] ? first : null;
}
