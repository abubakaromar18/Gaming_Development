import { add, clampToRect, rectAround, rectContainsStrict, rectIntersection, type Rect, type Vec2 } from "./math";
import { attenuation, softSampleOffsets, validateLight, type Light } from "./light";
import { pointInPolygon } from "./polygon";
import { SegmentGrid } from "./segmentGrid";
import { segmentBounds, splitAtIntersections, type Segment } from "./segment";
import { computeVisibility } from "./visibility";

/** One visibility polygon of a light: the region lit from one point of its disc. */
export interface LightSample {
  readonly origin: Vec2;
  /** Star-shaped from `origin`; fan-triangulate from it. */
  readonly polygon: readonly Vec2[];
  /** Share of the light's brightness this sample carries; a shape's weights sum to 1. */
  readonly weight: number;
}

/** Everything needed to draw or query one light this frame. */
export interface LightShape {
  readonly light: Light;
  readonly samples: readonly LightSample[];
}

export interface CasterStats {
  /** Shadow-casting segments after splitting. */
  segments: number;
  lights: number;
  polygons: number;
  vertices: number;
  /** Segments handed to the sweep after culling, summed over polygons. */
  segmentsSwept: number;
}

/**
 * Owns this frame's occluders and turns lights into visibility polygons.
 *
 * Each frame: `setOccluders` with every wall edge (static and moving), then
 * `cast` each light. Casting only considers walls inside the light's reach,
 * found through a spatial grid, and bounds the polygon by that reach rather than
 * the whole world, so a small light in a big level stays cheap.
 */
export class ShadowCaster {
  private readonly grid: SegmentGrid;
  private readonly splitGrid: SegmentGrid;
  private readonly scratch: number[] = [];
  readonly stats: CasterStats = { segments: 0, lights: 0, polygons: 0, vertices: 0, segmentsSwept: 0 };

  constructor(
    readonly bounds: Rect,
    cellSize = 128,
  ) {
    this.grid = new SegmentGrid(bounds, cellSize);
    this.splitGrid = new SegmentGrid(bounds, cellSize);
  }

  get segments(): readonly Segment[] {
    return this.grid.segments;
  }

  /** Replaces the occluders, splitting them where they cross so the sweep's preconditions hold. */
  setOccluders(raw: readonly Segment[]): void {
    this.splitGrid.build(raw);
    const split = splitAtIntersections(raw, (i) => this.splitGrid.query(segmentBounds(raw[i]!), []));
    this.grid.build(split);
    this.stats.segments = split.length;
  }

  /** Occluder segments whose grid cells overlap `area` (a superset of those inside it). */
  segmentsNear(area: Rect): Segment[] {
    this.scratch.length = 0;
    this.grid.query(area, this.scratch);
    return this.scratch.map((i) => this.grid.segments[i]!);
  }

  /** Visibility polygons for `light`, one per soft-shadow sample. */
  cast(light: Light, sampleCount = 1): LightShape {
    validateLight(light);
    if (!rectContainsStrict(this.bounds, light.position)) {
      throw new RangeError(`light at (${light.position.x}, ${light.position.y}) is outside the world`);
    }
    const reach = rectIntersection(rectAround(light.position, light.radius + light.softRadius), this.bounds)!;
    const nearby = this.segmentsNear(reach);
    const offsets = softSampleOffsets(sampleCount, light.softRadius);
    const weight = 1 / offsets.length;
    const samples: LightSample[] = offsets.map((offset) => {
      // A disc sample can poke past the world edge when the light hugs it; keep
      // it inside so the sweep's bounds still enclose it.
      const origin = clampToRect(add(light.position, offset), reach, 1e-3);
      const polygon = computeVisibility(origin, nearby, reach);
      this.stats.vertices += polygon.length;
      return { origin, polygon, weight };
    });
    this.stats.lights += 1;
    this.stats.polygons += samples.length;
    this.stats.segmentsSwept += nearby.length * samples.length;
    return { light, samples };
  }

  /** Light energy arriving at `p` from `shape`, shadows included. */
  illumination(p: Vec2, shape: LightShape): number {
    const base = attenuation(shape.light, p) * shape.light.intensity;
    if (base === 0) return 0;
    let visible = 0;
    for (const s of shape.samples) if (pointInPolygon(p, s.polygon)) visible += s.weight;
    return base * visible;
  }

  resetStats(): void {
    this.stats.lights = 0;
    this.stats.polygons = 0;
    this.stats.vertices = 0;
    this.stats.segmentsSwept = 0;
  }
}
