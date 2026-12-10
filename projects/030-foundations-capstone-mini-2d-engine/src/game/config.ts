/** Tunable numbers for the demo game, kept out of the logic so tests can shrink or exaggerate them. */
export type RockSize = 1 | 2 | 3;

export interface GameConfig {
  readonly width: number;
  readonly height: number;
  readonly ship: {
    readonly radius: number;
    /** Radians per second. */
    readonly turnSpeed: number;
    /** Pixels per second squared. */
    readonly thrust: number;
    /** Exponential drag rate per second (velocity × e^(−drag·dt)). */
    readonly drag: number;
    readonly maxSpeed: number;
    readonly fireInterval: number;
    readonly bulletSpeed: number;
    readonly bulletLife: number;
    readonly respawnDelay: number;
    readonly invulnerableTime: number;
    /** Respawn waits until no rock is within this distance of the centre. */
    readonly safeRadius: number;
  };
  readonly rocks: {
    readonly radius: Readonly<Record<RockSize, number>>;
    readonly minSpeed: Readonly<Record<RockSize, number>>;
    readonly maxSpeed: Readonly<Record<RockSize, number>>;
    readonly points: Readonly<Record<RockSize, number>>;
    readonly maxSpin: number;
    readonly shapeVariants: number;
  };
  readonly maxBullets: number;
  readonly maxParticles: number;
  readonly particlesPerExplosion: number;
  readonly startLives: number;
  readonly extraLifeEvery: number;
  readonly waveDelay: number;
  /** Large rocks in wave n = baseRocks + n − 1, capped at maxRocksPerWave. */
  readonly baseRocks: number;
  readonly maxRocksPerWave: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  width: 960,
  height: 640,
  ship: {
    radius: 12,
    turnSpeed: 4.2,
    thrust: 360,
    drag: 0.7,
    maxSpeed: 420,
    fireInterval: 0.16,
    bulletSpeed: 560,
    bulletLife: 0.9,
    respawnDelay: 1.5,
    invulnerableTime: 2.5,
    safeRadius: 120,
  },
  rocks: {
    radius: { 1: 13, 2: 26, 3: 46 },
    minSpeed: { 1: 70, 2: 45, 3: 25 },
    maxSpeed: { 1: 140, 2: 90, 3: 55 },
    points: { 1: 100, 2: 50, 3: 20 },
    maxSpin: 1.6,
    shapeVariants: 8,
  },
  maxBullets: 8,
  maxParticles: 256,
  particlesPerExplosion: 14,
  startLives: 3,
  extraLifeEvery: 10_000,
  waveDelay: 2,
  baseRocks: 4,
  maxRocksPerWave: 11,
};
