import { describe, expect, it } from "vitest";
import {
  LIGHT_VERTEX_FLOATS,
  LightError,
  LightMeshBuilder,
  Rng,
  ShadowCaster,
  attenuation,
  computeVisibility,
  distance,
  pointInPolygon,
  polygonArea,
  polygonEdges,
  rect,
  rectanglePolygon,
  softSampleOffsets,
  vec,
  type Light,
} from "../src/core";
import { freePoint, randomScene } from "./helpers";

const lamp = (overrides: Partial<Light> = {}): Light => ({
  position: vec(500, 350),
  radius: 200,
  color: [1, 1, 1],
  intensity: 1,
  softRadius: 0,
  cone: null,
  ...overrides,
});

describe("attenuation", () => {
  it("is 1 at the centre, falls smoothly, and is exactly 0 at the radius", () => {
    const l = lamp();
    expect(attenuation(l, l.position)).toBe(1);
    const values = [0, 50, 100, 150, 199].map((d) => attenuation(l, vec(500 + d, 350)));
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeLessThan(values[i - 1]!);
    expect(attenuation(l, vec(700, 350))).toBe(0);
  });

  it("lights only inside a spotlight's cone, with a soft edge", () => {
    const spot = lamp({ cone: { direction: 0, innerAngle: 0.2, outerAngle: 0.4 } });
    const at = (angle: number) => attenuation(spot, vec(500 + Math.cos(angle) * 100, 350 + Math.sin(angle) * 100));
    expect(at(0)).toBeCloseTo(attenuation(lamp(), vec(600, 350)));
    expect(at(0.3)).toBeGreaterThan(0);
    expect(at(0.3)).toBeLessThan(at(0.1));
    expect(at(0.5)).toBe(0);
    expect(at(Math.PI)).toBe(0);
  });

  it("validates lights", () => {
    const caster = new ShadowCaster(rect(0, 0, 1000, 700));
    expect(() => caster.cast(lamp({ radius: 0 }))).toThrow(LightError);
    expect(() => caster.cast(lamp({ softRadius: 300 }))).toThrow(LightError);
    expect(() => caster.cast(lamp({ cone: { direction: 0, innerAngle: 0.5, outerAngle: 0.4 } }))).toThrow(LightError);
    expect(() => caster.cast(lamp({ position: vec(-5, 10) }))).toThrow(RangeError);
  });
});

describe("softSampleOffsets", () => {
  it("covers the disc deterministically and evenly", () => {
    const pts = softSampleOffsets(32, 10);
    expect(pts).toHaveLength(32);
    expect(softSampleOffsets(32, 10)).toEqual(pts);
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(10);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    expect(Math.hypot(cx, cy)).toBeLessThan(1);
  });

  it("collapses to the centre for one sample", () => {
    expect(softSampleOffsets(1, 10)).toEqual([vec(0, 0)]);
    expect(() => softSampleOffsets(0, 10)).toThrow(RangeError);
  });
});

describe("ShadowCaster", () => {
  it("culls walls outside the light's reach without changing what it lights", () => {
    const rng = new Rng(11);
    for (let i = 0; i < 20; i++) {
      const scene = randomScene(rng, 30);
      const caster = new ShadowCaster(scene.bounds, 96);
      caster.setOccluders(scene.polygons.flatMap((p) => polygonEdges(p)));
      const light = lamp({ position: freePoint(rng, scene, 5), radius: rng.range(60, 300) });
      const shape = caster.cast(light);
      const full = computeVisibility(light.position, scene.segments, scene.bounds);
      expect(caster.stats.segmentsSwept).toBeLessThanOrEqual(caster.stats.segments);
      for (let k = 0; k < 200; k++) {
        const a = rng.range(0, 2 * Math.PI);
        const d = rng.range(0, light.radius * 0.98);
        const p = vec(light.position.x + Math.cos(a) * d, light.position.y + Math.sin(a) * d);
        if (p.x <= 0 || p.y <= 0 || p.x >= 1000 || p.y >= 700) continue;
        // Skip points hugging a wall, where either answer is fine.
        if (scene.segments.some((s) => distToSeg(p, s.a, s.b) < 0.05)) continue;
        expect(pointInPolygon(p, shape.samples[0]!.polygon)).toBe(pointInPolygon(p, full));
      }
      caster.resetStats();
    }
  });

  it("splits overlapping occluders so the sweep's preconditions hold", () => {
    const caster = new ShadowCaster(rect(0, 0, 400, 400));
    const a = rectanglePolygon(vec(200, 200), 100, 20);
    const b = rectanglePolygon(vec(200, 200), 20, 100);
    caster.setOccluders([...polygonEdges(a), ...polygonEdges(b)]);
    expect(caster.segments.length).toBe(16);
    const shape = caster.cast(lamp({ position: vec(60, 60), radius: 500 }));
    expect(pointInPolygon(vec(330, 330), shape.samples[0]!.polygon)).toBe(false);
    expect(pointInPolygon(vec(330, 60), shape.samples[0]!.polygon)).toBe(true);
  });

  it("produces a penumbra: soft samples light the shadow edge partially", () => {
    const bounds = rect(0, 0, 1000, 700);
    const caster = new ShadowCaster(bounds);
    caster.setOccluders(polygonEdges(rectanglePolygon(vec(500, 300), 40, 40)));
    const light = lamp({ position: vec(500, 150), radius: 600, softRadius: 20 });
    const hard = caster.cast({ ...light, softRadius: 0 }, 1);
    const soft = caster.cast(light, 24);
    expect(soft.samples).toHaveLength(24);
    expect(soft.samples.reduce((s, x) => s + x.weight, 0)).toBeCloseTo(1);
    // Deep in the umbra, at the shadow edge, and in the open.
    const umbra = vec(500, 450);
    const edge = vec(533, 450);
    const open = vec(700, 450);
    expect(caster.illumination(umbra, soft)).toBe(0);
    const partial = caster.illumination(edge, soft) / caster.illumination(open, soft);
    expect(partial).toBeGreaterThan(0.05);
    expect(partial).toBeLessThan(0.95);
    expect(caster.illumination(open, soft)).toBeCloseTo(caster.illumination(open, hard), 6);
  });
});

describe("LightMeshBuilder", () => {
  it("emits one triangle per polygon edge with the light's constants baked in", () => {
    const caster = new ShadowCaster(rect(0, 0, 1000, 700));
    caster.setOccluders(polygonEdges(rectanglePolygon(vec(520, 350), 30, 30)));
    const spot = lamp({ color: [1, 0.5, 0.25], intensity: 2, softRadius: 10, cone: { direction: Math.PI / 2, innerAngle: 0.3, outerAngle: 0.5 } });
    const shapes = [caster.cast(spot, 4), caster.cast(lamp({ position: vec(100, 100) }))];
    const builder = new LightMeshBuilder();
    const data = builder.build(shapes);
    const verts = shapes.flatMap((s) => s.samples).reduce((n, s) => n + s.polygon.length * 3, 0);
    expect(builder.vertexCount).toBe(verts);
    expect(data.length).toBe(verts * LIGHT_VERTEX_FLOATS);
    // First vertex: sample origin, true centre, radius, colour × intensity / 4 samples, facing, cone.
    expect(data[2]).toBe(500);
    expect(data[4]).toBe(200);
    expect(data[5]).toBeCloseTo(0.5);
    expect(data[6]).toBeCloseTo(0.25);
    expect(data[9]).toBeCloseTo(1);
    expect(data[10]).toBeCloseTo(Math.cos(0.3));
    // Point light marker cone on the last vertex.
    expect(data[data.length - 2]).toBe(-1);
    expect(data[data.length - 1]).toBe(-2);
    // Total fan area equals the polygon areas.
    let area = 0;
    for (let v = 0; v < builder.vertexCount; v += 3) {
      const o = v * LIGHT_VERTEX_FLOATS;
      const s = LIGHT_VERTEX_FLOATS;
      area += Math.abs((data[o + s]! - data[o]!) * (data[o + 2 * s + 1]! - data[o + 1]!) - (data[o + 2 * s]! - data[o]!) * (data[o + s + 1]! - data[o + 1]!)) / 2;
    }
    const expected = shapes.flatMap((s) => s.samples).reduce((a, s) => a + polygonArea(s.polygon), 0);
    expect(area / expected).toBeCloseTo(1, 3);
  });

  it("grows its buffer for many lights and reuses it afterwards", () => {
    const caster = new ShadowCaster(rect(0, 0, 1000, 700));
    caster.setOccluders(randomScene(new Rng(1), 40).segments);
    const builder = new LightMeshBuilder();
    const many = Array.from({ length: 60 }, (_, i) => caster.cast(lamp({ position: vec(20 + i * 16, 20 + i * 11), radius: 400 }), 4));
    builder.build(many);
    const big = builder.vertexCount;
    builder.build(many.slice(0, 1));
    expect(builder.vertexCount).toBeLessThan(big);
    expect(builder.data.length).toBe(builder.vertexCount * LIGHT_VERTEX_FLOATS);
  });
});

function distToSeg(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey)));
  return distance(p, vec(a.x + ex * t, a.y + ey * t));
}
