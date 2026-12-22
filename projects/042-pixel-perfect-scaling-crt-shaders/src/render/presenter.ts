import { MASK_KINDS, type CrtSettings, type FramePlan, type IndexedSurface, type PaletteImage, type Size } from "../core";
import { GlError, Program, createTexture } from "./gl";
import { CRT_FS, FULLSCREEN_VS, NEAREST_FS, PALETTE_FS, SHARP_FS } from "./shaders";

export const PRESENT_UNIFORMS = ["u_source", "u_sourceSize", "u_view"] as const;
export const CRT_UNIFORMS = [
  ...PRESENT_UNIFORMS,
  "u_curvature",
  "u_scanlines",
  "u_maskKind",
  "u_maskStrength",
  "u_vignette",
  "u_glow",
  "u_brightness",
] as const;

type PresentProgram = Program<(typeof PRESENT_UNIFORMS)[number]>;

/**
 * Executes a FramePlan on WebGL2. It owns three textures:
 *
 * - indices: R8UI, the 320×180 framebuffer of palette indices
 * - palette: RGBA8, 256 × 180, one palette per scanline
 * - colour:  RGBA8, 320×180 render target written by the palette pass and
 *            read (with LINEAR filtering for sharp bilinear) by the present pass
 *
 * It makes no decisions of its own: viewport, filter and CRT settings all come
 * from the plan, which is computed and tested in core.
 */
export class Presenter {
  private readonly indexTex: WebGLTexture;
  private readonly paletteTex: WebGLTexture;
  private readonly colorTex: WebGLTexture;
  private readonly colorFbo: WebGLFramebuffer;
  private readonly vao: WebGLVertexArrayObject;
  private readonly palettePass: Program<"u_indices" | "u_palette">;
  private readonly nearest: PresentProgram;
  private readonly sharp: PresentProgram;
  private readonly crt: Program<(typeof CRT_UNIFORMS)[number]>;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly source: Size,
  ) {
    const { width, height } = source;
    this.indexTex = createTexture(gl, { width, height, internalFormat: gl.R8UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_BYTE, filter: gl.NEAREST });
    this.paletteTex = createTexture(gl, { width: 256, height, internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.NEAREST });
    this.colorTex = createTexture(gl, { width, height, internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR });

    const fbo = gl.createFramebuffer();
    if (!fbo) throw new GlError("could not allocate framebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colorTex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new GlError("colour target is incomplete");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.colorFbo = fbo;

    const vao = gl.createVertexArray();
    if (!vao) throw new GlError("could not allocate vertex array");
    this.vao = vao;

    this.palettePass = new Program(gl, FULLSCREEN_VS, PALETTE_FS, "palette", ["u_indices", "u_palette"]);
    this.nearest = new Program(gl, FULLSCREEN_VS, NEAREST_FS, "nearest", PRESENT_UNIFORMS);
    this.sharp = new Program(gl, FULLSCREEN_VS, SHARP_FS, "sharp", PRESENT_UNIFORMS);
    this.crt = new Program(gl, FULLSCREEN_VS, CRT_FS, "crt", CRT_UNIFORMS);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  /** Copies this frame's indices and scanline palettes to the GPU. */
  upload(surface: IndexedSurface, palette: PaletteImage): void {
    const { gl } = this;
    if (surface.width !== this.source.width || surface.height !== this.source.height) {
      throw new GlError(`surface is ${surface.width}×${surface.height}, presenter expects ${this.source.width}×${this.source.height}`);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.indexTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, surface.width, surface.height, gl.RED_INTEGER, gl.UNSIGNED_BYTE, surface.pixels);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, palette.width, palette.height, gl.RGBA, gl.UNSIGNED_BYTE, palette.data);
  }

  draw(plan: FramePlan, crt: CrtSettings): void {
    const { gl, source } = this;
    gl.bindVertexArray(this.vao);

    // Pass 1: indices → colours at the virtual resolution.
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.colorFbo);
    gl.viewport(0, 0, source.width, source.height);
    gl.useProgram(this.palettePass.handle);
    this.bindTexture(0, this.indexTex, this.palettePass.uniforms.u_indices);
    this.bindTexture(1, this.paletteTex, this.palettePass.uniforms.u_palette);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: clear the letterbox, then draw the picture into the viewport only.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, plan.output.width, plan.output.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const vp = plan.viewport;
    const glY = plan.output.height - vp.y - vp.height; // GL's origin is bottom-left
    gl.viewport(vp.x, glY, vp.width, vp.height);

    const program = plan.filter === "crt" ? this.crt : plan.filter === "sharp" ? this.sharp : this.nearest;
    gl.useProgram(program.handle);
    this.bindTexture(0, this.colorTex, program.uniforms.u_source);
    gl.uniform2f(program.uniforms.u_sourceSize, source.width, source.height);
    gl.uniform4f(program.uniforms.u_view, vp.x, glY, vp.width, vp.height);
    if (plan.filter === "crt") {
      const u = this.crt.uniforms;
      gl.uniform1f(u.u_curvature, crt.curvature);
      gl.uniform1f(u.u_scanlines, crt.scanlines);
      gl.uniform1i(u.u_maskKind, MASK_KINDS.indexOf(crt.mask));
      gl.uniform1f(u.u_maskStrength, crt.maskStrength);
      gl.uniform1f(u.u_vignette, crt.vignette);
      gl.uniform1f(u.u_glow, crt.glow);
      gl.uniform1f(u.u_brightness, crt.brightness);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private bindTexture(unit: number, tex: WebGLTexture, location: WebGLUniformLocation): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(location, unit);
  }
}
