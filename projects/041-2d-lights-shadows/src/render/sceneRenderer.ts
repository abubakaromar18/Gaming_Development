import { fanTriangles, type Vec2 } from "../core";
import { GlError, createProgram, uniform, type LightTarget } from "./gl";
import { COMPOSITE_FS, FULLSCREEN_VS, SHAPE_FS, SHAPE_VS } from "./shaders";

export type Rgba = readonly [number, number, number, number];

/** Collects flat-coloured triangles or lines on the CPU, then draws them in one call. */
export class ShapeBatch {
  private data: number[] = [];

  clear(): void {
    this.data.length = 0;
  }

  get vertexCount(): number {
    return this.data.length / 6;
  }

  get floats(): readonly number[] {
    return this.data;
  }

  /** A convex polygon, fanned from its vertex average (inside any convex shape). */
  polygon(points: readonly Vec2[], color: Rgba): void {
    let cx = 0;
    let cy = 0;
    for (const p of points) {
      cx += p.x;
      cy += p.y;
    }
    const tris = fanTriangles({ x: cx / points.length, y: cy / points.length }, points);
    for (let i = 0; i < tris.length; i += 2) this.data.push(tris[i]!, tris[i + 1]!, ...color);
  }

  circle(center: Vec2, radius: number, color: Rgba, sides = 20): void {
    const ring: Vec2[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      ring.push({ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius });
    }
    this.polygon(ring, color);
  }

  line(a: Vec2, b: Vec2, color: Rgba): void {
    this.data.push(a.x, a.y, ...color, b.x, b.y, ...color);
  }

  outline(points: readonly Vec2[], color: Rgba): void {
    for (let i = 0; i < points.length; i++) this.line(points[i]!, points[(i + 1) % points.length]!, color);
  }
}

/** Draws the lit floor and the flat shapes over it. */
export class SceneRenderer {
  private readonly composite: WebGLProgram;
  private readonly shapes: WebGLProgram;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly shapeVao: WebGLVertexArrayObject;
  private readonly shapeVbo: WebGLBuffer;
  private readonly u: {
    light: WebGLUniformLocation;
    resolution: WebGLUniformLocation;
    world: WebGLUniformLocation;
    exposure: WebGLUniformLocation;
    shapeView: WebGLUniformLocation;
  };

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.composite = createProgram(gl, FULLSCREEN_VS, COMPOSITE_FS, "composite");
    this.shapes = createProgram(gl, SHAPE_VS, SHAPE_FS, "shape");
    this.u = {
      light: uniform(gl, this.composite, "uLight"),
      resolution: uniform(gl, this.composite, "uResolution"),
      world: uniform(gl, this.composite, "uWorld"),
      exposure: uniform(gl, this.composite, "uExposure"),
      shapeView: uniform(gl, this.shapes, "uView"),
    };
    const emptyVao = gl.createVertexArray();
    const shapeVao = gl.createVertexArray();
    const shapeVbo = gl.createBuffer();
    if (!emptyVao || !shapeVao || !shapeVbo) throw new GlError("could not allocate scene buffers");
    this.emptyVao = emptyVao;
    this.shapeVao = shapeVao;
    this.shapeVbo = shapeVbo;
    gl.bindVertexArray(shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, shapeVbo);
    const pos = gl.getAttribLocation(this.shapes, "aPosition");
    const col = gl.getAttribLocation(this.shapes, "aColor");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(col);
    gl.vertexAttribPointer(col, 4, gl.FLOAT, false, 24, 8);
    gl.bindVertexArray(null);
  }

  drawFloor(light: LightTarget, worldWidth: number, worldHeight: number, exposure: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.composite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, light.texture);
    gl.uniform1i(this.u.light, 0);
    gl.uniform2f(this.u.resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform2f(this.u.world, worldWidth, worldHeight);
    gl.uniform1f(this.u.exposure, exposure);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  drawShapes(batch: ShapeBatch, view: Float32Array, mode: "triangles" | "lines"): void {
    if (batch.vertexCount === 0) return;
    const gl = this.gl;
    gl.useProgram(this.shapes);
    gl.uniform4fv(this.u.shapeView, view);
    gl.bindVertexArray(this.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(batch.floats), gl.STREAM_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(mode === "triangles" ? gl.TRIANGLES : gl.LINES, 0, batch.vertexCount);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
