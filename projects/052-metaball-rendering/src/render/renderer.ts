import {
  FLOATS_PER_BALL,
  MAX_PER_PIXEL_BALLS,
  MAX_SPLAT_BALLS,
  packBalls,
  type Ball,
  type Kernel,
  type KernelName,
  type RenderCaps,
  type RenderPlan,
  type Rgb,
  type Size,
  type StyleName,
  type Viewport,
} from "../core";
import { GlError, Program } from "./gl";
import {
  COMPOSITE_FS,
  COMPOSITE_UNIFORMS,
  FULLSCREEN_VS,
  PER_PIXEL_UNIFORMS,
  SPLAT_UNIFORMS,
  SPLAT_VS,
  STYLE_INDEX,
  perPixelFs,
  splatFs,
} from "./shaders";

type PerPixelProgram = Program<(typeof PER_PIXEL_UNIFORMS)[number]>;
type SplatProgram = Program<(typeof SPLAT_UNIFORMS)[number]>;

export interface FrameInput {
  readonly plan: RenderPlan;
  readonly balls: readonly Ball[];
  readonly kernel: Kernel;
  readonly style: StyleName;
  readonly threshold: number;
  readonly background: Rgb;
  readonly output: Size;
  readonly viewport: Viewport;
}

/** Probes what the splat path needs. */
export function detectCaps(gl: WebGL2RenderingContext): RenderCaps {
  return { floatTargets: gl.getExtension("EXT_color_buffer_float") !== null };
}

/**
 * Executes a RenderPlan. Programs are compiled lazily per kernel (the kernel
 * is baked in as a function, not branched on per ball) and cached.
 *
 * Splat resources: two RGBA16F textures the size of the viewport, attached
 * to one framebuffer as MRT targets 0 (value, gradient) and 1 (colour sums),
 * and an instance buffer filled with the same packing as the uniform array.
 */
export class MetaballRenderer {
  private readonly packed = new Float32Array(MAX_SPLAT_BALLS * FLOATS_PER_BALL);
  private readonly perPixel = new Map<KernelName, PerPixelProgram>();
  private readonly splat = new Map<KernelName, SplatProgram>();
  private readonly composite: Program<(typeof COMPOSITE_UNIFORMS)[number]>;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly splatVao: WebGLVertexArrayObject;
  private readonly instances: WebGLBuffer;
  private target: { fbo: WebGLFramebuffer; field: WebGLTexture; colors: WebGLTexture; width: number; height: number } | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly caps: RenderCaps,
  ) {
    this.composite = new Program(gl, FULLSCREEN_VS, COMPOSITE_FS, "composite", COMPOSITE_UNIFORMS);
    this.emptyVao = this.createVao();
    this.splatVao = this.createVao();
    const buffer = gl.createBuffer();
    if (!buffer) throw new GlError("could not allocate instance buffer");
    this.instances = buffer;
    gl.bindVertexArray(this.splatVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.packed.byteLength, gl.DYNAMIC_DRAW);
    const stride = FLOATS_PER_BALL * 4;
    for (const [location, offset] of [[0, 0], [1, 16]] as const) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 4, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
  }

  render(f: FrameInput): void {
    const { gl } = this;
    const count = packBalls(f.balls.slice(0, f.plan.ballCount), f.kernel, this.packed);
    const vp = f.viewport;
    const glY = f.output.height - vp.y - vp.height;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, f.output.width, f.output.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (f.plan.mode === "splat") {
      this.splatField(f.kernel.name, count, vp);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(vp.x, glY, vp.width, vp.height);
      const p = this.composite;
      gl.useProgram(p.handle);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.target!.field);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.target!.colors);
      gl.uniform1i(p.uniforms.u_field, 0);
      gl.uniform1i(p.uniforms.u_colors, 1);
      gl.uniform4f(p.uniforms.u_view, vp.x, glY, vp.height, vp.pixelsPerUnit);
      this.setShading(p.uniforms, f);
    } else {
      gl.viewport(vp.x, glY, vp.width, vp.height);
      const p = this.perPixelProgram(f.kernel.name);
      gl.useProgram(p.handle);
      if (count > 0) gl.uniform4fv(p.uniforms.u_balls, this.packed, 0, Math.min(count, MAX_PER_PIXEL_BALLS) * FLOATS_PER_BALL);
      gl.uniform1i(p.uniforms.u_count, count);
      gl.uniform4f(p.uniforms.u_view, vp.x, glY, vp.height, vp.pixelsPerUnit);
      this.setShading(p.uniforms, f);
    }
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /** Pass 1 of the splat path: additive quads into the float field targets. */
  private splatField(kernel: KernelName, count: number, vp: Viewport): void {
    const { gl } = this;
    const target = this.ensureTarget(vp.width, vp.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    if (count === 0) return;

    const p = this.splatProgram(kernel);
    gl.useProgram(p.handle);
    gl.uniform2f(p.uniforms.u_world, target.width / vp.pixelsPerUnit, target.height / vp.pixelsPerUnit);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.packed, 0, count * FLOATS_PER_BALL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.splatVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  private setShading(u: Record<"u_threshold" | "u_style" | "u_background", WebGLUniformLocation>, f: FrameInput): void {
    const { gl } = this;
    gl.uniform1f(u.u_threshold, f.threshold);
    gl.uniform1i(u.u_style, STYLE_INDEX[f.style]);
    gl.uniform3f(u.u_background, f.background[0], f.background[1], f.background[2]);
  }

  private perPixelProgram(kernel: KernelName): PerPixelProgram {
    let p = this.perPixel.get(kernel);
    if (!p) {
      p = new Program(this.gl, FULLSCREEN_VS, perPixelFs(kernel), `per-pixel ${kernel}`, PER_PIXEL_UNIFORMS);
      this.perPixel.set(kernel, p);
    }
    return p;
  }

  private splatProgram(kernel: KernelName): SplatProgram {
    let p = this.splat.get(kernel);
    if (!p) {
      p = new Program(this.gl, SPLAT_VS, splatFs(kernel), `splat ${kernel}`, SPLAT_UNIFORMS);
      this.splat.set(kernel, p);
    }
    return p;
  }

  private ensureTarget(width: number, height: number) {
    if (this.target && this.target.width === width && this.target.height === height) return this.target;
    if (!this.caps.floatTargets) throw new GlError("splat mode needs EXT_color_buffer_float");
    const { gl } = this;
    if (this.target) {
      gl.deleteFramebuffer(this.target.fbo);
      gl.deleteTexture(this.target.field);
      gl.deleteTexture(this.target.colors);
    }
    const field = this.floatTexture(width, height);
    const colors = this.floatTexture(width, height);
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new GlError("could not allocate framebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, field, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, colors, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new GlError("float field target is incomplete");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.target = { fbo, field, colors, width, height };
    return this.target;
  }

  private floatTexture(width: number, height: number): WebGLTexture {
    const { gl } = this;
    const tex = gl.createTexture();
    if (!tex) throw new GlError("could not allocate texture");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private createVao(): WebGLVertexArrayObject {
    const vao = this.gl.createVertexArray();
    if (!vao) throw new GlError("could not allocate vertex array");
    return vao;
  }
}
