import {
  Rng,
  pointInPolygon,
  polygonEdges,
  rect,
  rectanglePolygon,
  regularPolygon,
  splitAtIntersections,
  vec,
  type Rect,
  type Segment,
  type Vec2,
} from "../src/core";

export interface Scene {
  readonly bounds: Rect;
  readonly polygons: Vec2[][];
  /** Polygon edges, split so none cross (overlapping shapes are allowed). */
  readonly segments: Segment[];
}

/** Random boxes, rotated boxes and n-gons, which may overlap each other. */
export function randomScene(rng: Rng, count: number, bounds: Rect = rect(0, 0, 1000, 700)): Scene {
  const polygons: Vec2[][] = [];
  for (let i = 0; i < count; i++) {
    const c = vec(rng.range(bounds.minX + 40, bounds.maxX - 40), rng.range(bounds.minY + 40, bounds.maxY - 40));
    polygons.push(
      rng.next() < 0.5
        ? rectanglePolygon(c, rng.range(10, 120), rng.range(10, 120), rng.range(0, Math.PI))
        : regularPolygon(c, rng.range(8, 60), rng.int(3, 8), rng.range(0, Math.PI)),
    );
  }
  const segments = splitAtIntersections(polygons.flatMap((p) => polygonEdges(p)));
  return { bounds, polygons, segments };
}

/** A random point strictly inside the bounds and outside every polygon. */
export function freePoint(rng: Rng, scene: Scene, margin = 2): Vec2 {
  for (let tries = 0; tries < 10_000; tries++) {
    const p = vec(
      rng.range(scene.bounds.minX + margin, scene.bounds.maxX - margin),
      rng.range(scene.bounds.minY + margin, scene.bounds.maxY - margin),
    );
    if (!scene.polygons.some((poly) => pointInPolygon(p, poly))) return p;
  }
  throw new Error("scene has no free space");
}
