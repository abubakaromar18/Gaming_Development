/**
 * The game's asset manifest. Every asset is generated, never downloaded:
 *
 * - `rockShapes` is pure data (jagged polygons from a seed), produced by a core
 *   loader that runs anywhere, including tests.
 * - `sprite` assets are vector *recipes*; the browser layer registers a loader
 *   that rasterizes each recipe onto an offscreen canvas once, so the renderer
 *   blits a cached bitmap instead of re-tracing paths every frame.
 */
import { defineAsset, mulberry32, randRange, type AssetHandle, type AssetManager, type Vec } from "../engine";

export type Polygon = readonly Vec[];

export interface SpritePath {
  readonly points: Polygon;
  readonly fill?: string;
  readonly stroke?: string;
  readonly lineWidth?: number;
}

/** Resolution-independent description of a sprite, centred on its origin. */
export interface SpriteRecipe {
  readonly width: number;
  readonly height: number;
  readonly paths: readonly SpritePath[];
}

export interface RockShapeParams {
  readonly seed: number;
  readonly variants: number;
  readonly vertices: number;
}

/** Ship pointing along +x (angle 0), sized for a 12 px collision radius. */
export const SHIP_RECIPE: SpriteRecipe = {
  width: 32,
  height: 28,
  paths: [
    {
      points: [
        { x: 15, y: 0 },
        { x: -11, y: -11 },
        { x: -6, y: 0 },
        { x: -11, y: 11 },
      ],
      fill: "#0f1a2c",
      stroke: "#e8f1ff",
      lineWidth: 2,
    },
    { points: [{ x: 4, y: -2 }, { x: 8, y: 0 }, { x: 4, y: 2 }], fill: "#7cc4ff" },
  ],
};

export const ROCK_SHAPES: AssetHandle<readonly Polygon[]> = defineAsset("rockShapes", "shapes.rocks", {
  seed: 0x5eed,
  variants: 8,
  vertices: 11,
} satisfies RockShapeParams);

/** Sprite handles carry an opaque platform image; the core only uses their keys. */
export const SHIP_SPRITE: AssetHandle<unknown> = defineAsset("sprite", "sprite.ship", SHIP_RECIPE);

export const MANIFEST: readonly AssetHandle<unknown>[] = [ROCK_SHAPES, SHIP_SPRITE];

/**
 * Jagged unit-radius polygons. Radii vary between 0.72 and 1.08 so the shape
 * stays roughly inside its collision circle (radius 1 after scaling).
 */
export function generateRockShapes(params: RockShapeParams): Polygon[] {
  if (params.variants < 1 || params.vertices < 3) throw new RangeError("need at least one variant with 3+ vertices");
  const rng = mulberry32(params.seed);
  const shapes: Polygon[] = [];
  for (let v = 0; v < params.variants; v++) {
    const points: Vec[] = [];
    for (let i = 0; i < params.vertices; i++) {
      const angle = (i / params.vertices) * Math.PI * 2 + randRange(rng, -0.18, 0.18);
      const r = randRange(rng, 0.72, 1.08);
      points.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
    }
    shapes.push(points);
  }
  return shapes;
}

function isRockShapeParams(value: unknown): value is RockShapeParams {
  const p = value as Partial<RockShapeParams> | null;
  return typeof p?.seed === "number" && typeof p.variants === "number" && typeof p.vertices === "number";
}

/** Registers the loaders that need no platform services. */
export function registerCoreLoaders(assets: AssetManager): void {
  assets.register("rockShapes", async (handle) => {
    if (!isRockShapeParams(handle.params)) throw new TypeError(`invalid rockShapes params for "${handle.key}"`);
    return generateRockShapes(handle.params);
  });
}
