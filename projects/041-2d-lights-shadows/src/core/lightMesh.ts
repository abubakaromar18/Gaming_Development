import type { LightShape } from "./shadowCaster";

/**
 * Interleaved vertex layout for the light pass, shared with the WebGL renderer:
 *
 *   offset 0  position  (x, y)          world-space fan vertex
 *   offset 2  center    (x, y)          true light centre, for falloff
 *   offset 4  radius
 *   offset 5  color     (r, g, b)       already × intensity × sample weight
 *   offset 8  direction (cos, sin)      spot facing
 *   offset 10 cone      (cosInner, cosOuter)
 *
 * Every light, spot or point, hard or soft, becomes plain triangles in one
 * buffer, so the whole light pass is a single draw call. Point lights use a
 * cone of (-1, -2): every direction's cosine is ≥ -1, so the shader's
 * smoothstep returns 1 with no branch.
 */
export const LIGHT_VERTEX_FLOATS = 12;
export const LIGHT_ATTRIBUTES = [
  { name: "aPosition", size: 2, offset: 0 },
  { name: "aCenter", size: 2, offset: 2 },
  { name: "aRadius", size: 1, offset: 4 },
  { name: "aColor", size: 3, offset: 5 },
  { name: "aDirection", size: 2, offset: 8 },
  { name: "aCone", size: 2, offset: 10 },
] as const;

const POINT_CONE = [-1, -2] as const;

/** Builds the light-pass vertex buffer, reusing its storage across frames. */
export class LightMeshBuilder {
  private buffer = new Float32Array(LIGHT_VERTEX_FLOATS * 3 * 1024);
  private used = 0;

  /** Vertices written by the last `build`. */
  get vertexCount(): number {
    return this.used / LIGHT_VERTEX_FLOATS;
  }

  /** View of the floats written by the last `build`; valid until the next call. */
  get data(): Float32Array {
    return this.buffer.subarray(0, this.used);
  }

  build(shapes: readonly LightShape[]): Float32Array {
    this.used = 0;
    for (const { light, samples } of shapes) {
      const { cone } = light;
      const dirX = cone ? Math.cos(cone.direction) : 1;
      const dirY = cone ? Math.sin(cone.direction) : 0;
      const cosInner = cone ? Math.cos(cone.innerAngle) : POINT_CONE[0];
      const cosOuter = cone ? Math.cos(cone.outerAngle) : POINT_CONE[1];
      for (const { origin, polygon, weight } of samples) {
        const k = light.intensity * weight;
        // Per-vertex constants for this sample; only the position varies.
        const tail = [
          light.position.x,
          light.position.y,
          light.radius,
          light.color[0] * k,
          light.color[1] * k,
          light.color[2] * k,
          dirX,
          dirY,
          cosInner,
          cosOuter,
        ];
        const n = polygon.length;
        this.reserve(n * 3 * LIGHT_VERTEX_FLOATS);
        for (let i = 0; i < n; i++) {
          const p = polygon[i]!;
          const q = polygon[(i + 1) % n]!;
          this.vertex(origin.x, origin.y, tail);
          this.vertex(p.x, p.y, tail);
          this.vertex(q.x, q.y, tail);
        }
      }
    }
    return this.data;
  }

  private vertex(x: number, y: number, tail: readonly number[]): void {
    this.buffer[this.used] = x;
    this.buffer[this.used + 1] = y;
    this.buffer.set(tail, this.used + 2);
    this.used += LIGHT_VERTEX_FLOATS;
  }

  private reserve(extra: number): void {
    if (this.used + extra <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.used + extra) size *= 2;
    const next = new Float32Array(size);
    next.set(this.buffer.subarray(0, this.used));
    this.buffer = next;
  }
}
