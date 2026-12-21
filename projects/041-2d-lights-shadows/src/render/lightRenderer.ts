import { LIGHT_ATTRIBUTES, LIGHT_VERTEX_FLOATS, LightMeshBuilder, type LightShape, type Rgb } from "../core";
import { GlError, LightTarget, createProgram, uniform } from "./gl";
import { LIGHT_FS, LIGHT_VS } from "./shaders";

/**
 * Accumulates every light into an off-screen buffer in one draw call.
 *
 * The buffer starts at the ambient colour, and each light's visibility
 * polygons are added on top with ONE/ONE blending. Soft lights simply contribute
 * more, dimmer polygons; where they overlap, the sum forms the penumbra.
 */
export class LightRenderer {
  readonly target: LightTarget;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly uView: WebGLUniformLocation;
  private readonly mesh = new LightMeshBuilder();
  private capacity = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    width: number,
    height: number,
  ) {
    this.target = new LightTarget(gl, width, height);
    this.program = createProgram(gl, LIGHT_VS, LIGHT_FS, "light");
    this.uView = uniform(gl, this.program, "uView");
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) throw new GlError("could not allocate light buffers");
    this.vao = vao;
    this.vbo = vbo;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const stride = LIGHT_VERTEX_FLOATS * 4;
    for (const attr of LIGHT_ATTRIBUTES) {
      const loc = gl.getAttribLocation(this.program, attr.name);
      if (loc < 0) throw new GlError(`light attribute ${attr.name} missing`);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, attr.size, gl.FLOAT, false, stride, attr.offset * 4);
    }
    gl.bindVertexArray(null);
  }

  /** Triangles drawn by the last `render`. */
  get triangleCount(): number {
    return this.mesh.vertexCount / 3;
  }

  render(shapes: readonly LightShape[], ambient: Rgb, view: Float32Array): void {
    const gl = this.gl;
    const data = this.mesh.build(shapes);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.framebuffer);
    gl.viewport(0, 0, this.target.width, this.target.height);
    gl.clearColor(ambient[0], ambient[1], ambient[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (data.length > 0) {
      gl.useProgram(this.program);
      gl.uniform4fv(this.uView, view);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      // Orphan-and-refill: grow the buffer only when needed, otherwise overwrite
      // in place so the driver can reuse its allocation.
      if (data.byteLength > this.capacity) {
        this.capacity = data.byteLength * 2;
        gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, this.mesh.vertexCount);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}
