/** Tunables for the simulation. Validated once, at construction. */
export interface GameConfig {
  readonly width: number;
  readonly height: number;
  readonly basketWidth: number;
  readonly basketHeight: number;
  /** Top edge of the basket. */
  readonly basketY: number;
  /** Pixels per second at full input. */
  readonly basketSpeed: number;
  readonly objectRadius: number;
  readonly lives: number;
  /** Grace period after a rock hit, during which rocks pass through. */
  readonly invulnerableSeconds: number;
  readonly waveSeconds: number;
  readonly baseFallSpeed: number;
  readonly fallSpeedPerWave: number;
  /** Seconds between spawns in wave 1; multiplied by `spawnIntervalFactor` each wave. */
  readonly baseSpawnInterval: number;
  readonly spawnIntervalFactor: number;
  readonly minSpawnInterval: number;
  readonly baseRockChance: number;
  readonly rockChancePerWave: number;
  readonly maxRockChance: number;
  readonly goldenChance: number;
  /** Larger `dt` values are split into sub-steps of at most this length so objects can't tunnel. */
  readonly maxStep: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  width: 480,
  height: 640,
  basketWidth: 76,
  basketHeight: 14,
  basketY: 596,
  basketSpeed: 440,
  objectRadius: 11,
  lives: 3,
  invulnerableSeconds: 1.2,
  waveSeconds: 20,
  baseFallSpeed: 170,
  fallSpeedPerWave: 28,
  baseSpawnInterval: 0.85,
  spawnIntervalFactor: 0.88,
  minSpawnInterval: 0.28,
  baseRockChance: 0.22,
  rockChancePerWave: 0.04,
  maxRockChance: 0.5,
  goldenChance: 0.08,
  maxStep: 1 / 60,
};

export function validateConfig(config: GameConfig): GameConfig {
  const positive: Array<keyof GameConfig> = [
    "width", "height", "basketWidth", "basketHeight", "basketSpeed", "objectRadius",
    "waveSeconds", "baseFallSpeed", "baseSpawnInterval", "minSpawnInterval", "maxStep",
  ];
  for (const key of positive) {
    const value = config[key];
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${key} must be a positive number, got ${value}`);
  }
  if (!Number.isInteger(config.lives) || config.lives < 1) throw new RangeError(`lives must be a positive integer, got ${config.lives}`);
  if (config.basketWidth >= config.width) throw new RangeError("basketWidth must be smaller than width");
  if (config.basketY < 0 || config.basketY + config.basketHeight > config.height) throw new RangeError("basket must fit inside the field");
  if (!(config.spawnIntervalFactor > 0 && config.spawnIntervalFactor <= 1)) throw new RangeError("spawnIntervalFactor must be in (0, 1]");
  for (const key of ["baseRockChance", "maxRockChance", "goldenChance"] as const) {
    const value = config[key];
    if (!(value >= 0 && value <= 1)) throw new RangeError(`${key} must be in [0, 1], got ${value}`);
  }
  if (config.invulnerableSeconds < 0 || config.fallSpeedPerWave < 0 || config.rockChancePerWave < 0) {
    throw new RangeError("invulnerableSeconds, fallSpeedPerWave, and rockChancePerWave must be >= 0");
  }
  return config;
}
