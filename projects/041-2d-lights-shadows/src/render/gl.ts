export class GlError extends Error {
  override readonly name = "GlError";
}

function compile(gl: WebGL2RenderingContext, type: GLenum, source: string, label: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new GlError(`could not allocate ${label} shader`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "(no log)";
    gl.deleteShader(shader);
    throw new GlError(`${label} shader failed to compile:\n${log}`);
  }
  return shader;
}

export function createProgram(gl: WebGL2RenderingContext, vs: string, fs: string, label: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new GlError(`could not allocate ${label} program`);
  const v = compile(gl, gl.VERTEX_SHADER, vs, `${label} vertex`);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs, `${label} fragment`);
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new GlError(`${label} program failed to link:\n${gl.getProgramInfoLog(program) ?? "(no log)"}`);
  }
  return program;
}

export function uniform(gl: WebGL2RenderingContext, program: WebGLProgram, name: string): WebGLUniformLocation {
  const loc = gl.getUniformLocation(program, name);
  if (!loc) throw new GlError(`uniform ${name} not found (optimised away?)`);
  return loc;
}

/** Maps world space (x right, y down, 0..width × 0..height) to clip space, as a vec4 for the shaders. */
export const worldToClip = (width: number, height: number): Float32Array =>
  new Float32Array([2 / width, -2 / height, -1, 1]);

/**
 * Off-screen colour target for light accumulation.
 *
 * Half-float when the browser can render to it, so overlapping lights can add
 * past 1.0 and be tone-mapped later instead of clipping to white. Falls back to
 * 8-bit, where bright overlaps saturate.
 */
export class LightTarget {
  readonly framebuffer: WebGLFramebuffer;
  readonly texture: WebGLTexture;
  readonly hdr: boolean;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly width: number,
    readonly height: number,
  ) {
    const fb = gl.createFramebuffer();
    const tex = gl.createTexture();
    if (!fb || !tex) throw new GlError("could not allocate the light buffer");
    this.framebuffer = fb;
    this.texture = tex;
    this.hdr = gl.getExtension("EXT_color_buffer_float") !== null && this.allocate(gl.RGBA16F, gl.HALF_FLOAT);
    if (!this.hdr && !this.allocate(gl.RGBA8, gl.UNSIGNED_BYTE)) {
      throw new GlError("no renderable format for the light buffer");
    }
  }

  private allocate(internalFormat: GLenum, type: GLenum): boolean {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, this.width, this.height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok;
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }
}
