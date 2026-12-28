/**
 * A procedurally generated terrain map for the demo, built on the library.
 *
 * Heights start as seeded noise, then are blurred by averaging each hex with its
 * neighbours a few times. Hex neighbourhoods are isotropic (all six neighbours
 * are the same distance away), so the blur spreads evenly with no square-grid
 * diagonal artefacts. Height bands then become terrain types.
 */
import { distance, hexKey, neighbors, ORIGIN, type Hex } from "./hex";
import { HexMap, hexagonShape } from "./hexMap";
import type { Rng } from "./rng";
import type { StepCost } from "./search";

export type Terrain = "water" | "sand" | "grass" | "forest" | "hills" | "mountain";

export interface TerrainRule {
  /** Movement cost to enter; `Infinity` means impassable. */
  readonly cost: number;
  /** Whether it blocks line of sight. */
  readonly opaque: boolean;
}

export const TERRAIN_RULES: Readonly<Record<Terrain, TerrainRule>> = {
  water: { cost: Infinity, opaque: false },
  sand: { cost: 1, opaque: false },
  grass: { cost: 1, opaque: false },
  forest: { cost: 2, opaque: true },
  hills: { cost: 3, opaque: false },
  mountain: { cost: Infinity, opaque: true },
};

export interface WorldConfig {
  readonly radius: number;
  /** Neighbour-averaging passes; more passes give larger, smoother regions. */
  readonly smoothing: number;
  /** Upper height bound (0..1) for each band, lowest first. Anything above the last is mountain. */
  readonly bands: readonly (readonly [Terrain, number])[];
  /** How strongly heights sink towards the rim, so the map reads as an island. */
  readonly islandFalloff: number;
}

export const DEFAULT_WORLD: WorldConfig = {
  radius: 9,
  smoothing: 3,
  bands: [
    ["water", 0.34],
    ["sand", 0.4],
    ["grass", 0.58],
    ["forest", 0.7],
    ["hills", 0.8],
  ],
  islandFalloff: 0.35,
};

export class World {
  readonly tiles: HexMap<Terrain>;

  constructor(
    tiles: HexMap<Terrain>,
    readonly rules: Readonly<Record<Terrain, TerrainRule>> = TERRAIN_RULES,
  ) {
    if (tiles.size === 0) throw new RangeError("a world needs at least one tile");
    this.tiles = tiles;
  }

  static generate(rng: Rng, config: WorldConfig = DEFAULT_WORLD): World {
    validate(config);
    const shape = hexagonShape(config.radius);
    let heights = HexMap.fromHexes(shape, () => rng());
    for (let pass = 0; pass < config.smoothing; pass++) {
      const prev = heights;
      heights = prev.map((v, h) => {
        let sum = v;
        let count = 1;
        for (const n of neighbors(h)) {
          const nv = prev.get(n);
          if (nv !== undefined) {
            sum += nv;
            count++;
          }
        }
        return sum / count;
      });
    }
    const normalised = normalise(heights);
    const tiles = normalised.map((v, h) => {
      const rim = config.radius === 0 ? 0 : distance(h, ORIGIN) / config.radius;
      return classify(v - config.islandFalloff * rim * rim + config.islandFalloff / 3, config.bands);
    });
    return new World(tiles);
  }

  terrainAt(h: Hex): Terrain | undefined {
    return this.tiles.get(h);
  }

  contains(h: Hex): boolean {
    return this.tiles.has(h);
  }

  /** Off-map hexes are impassable, which keeps every search bounded. */
  readonly stepCost: StepCost = (_from, to) => {
    const t = this.tiles.get(to);
    return t === undefined ? Infinity : this.rules[t].cost;
  };

  readonly isOpaque = (h: Hex): boolean => {
    const t = this.tiles.get(h);
    return t === undefined || this.rules[t].opaque;
  };

  isPassable(h: Hex): boolean {
    const t = this.tiles.get(h);
    return t !== undefined && this.rules[t].cost !== Infinity;
  }

  /** The passable hex nearest the centre: where the demo drops its unit. */
  startHex(): Hex {
    let best: Hex | undefined;
    let bestDist = Infinity;
    for (const h of this.tiles.hexes()) {
      const d = distance(h, ORIGIN);
      if (this.isPassable(h) && (d < bestDist || (d === bestDist && best !== undefined && hexKey(h) < hexKey(best)))) {
        best = h;
        bestDist = d;
      }
    }
    if (!best) throw new RangeError("world has no passable tile");
    return best;
  }
}

function validate(config: WorldConfig): void {
  if (!Number.isInteger(config.radius) || config.radius < 0) throw new RangeError("world radius must be a non-negative integer");
  if (!Number.isInteger(config.smoothing) || config.smoothing < 0) throw new RangeError("smoothing must be a non-negative integer");
  let prev = -Infinity;
  for (const [, limit] of config.bands) {
    if (!(limit > prev)) throw new RangeError("terrain bands must have strictly increasing limits");
    prev = limit;
  }
}

function normalise(heights: HexMap<number>): HexMap<number> {
  let min = Infinity;
  let max = -Infinity;
  for (const [, v] of heights.entries()) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const span = max - min;
  return heights.map((v) => (span === 0 ? 0.5 : (v - min) / span));
}

function classify(height: number, bands: WorldConfig["bands"]): Terrain {
  for (const [terrain, limit] of bands) if (height < limit) return terrain;
  return "mountain";
}
