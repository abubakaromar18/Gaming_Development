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

/** A linked program plus its uniform locations, looked up once by name. */
export class Program<U extends string> {
  readonly handle: WebGLProgram;
  readonly uniforms: Readonly<Record<U, WebGLUniformLocation>>;

  constructor(gl: WebGL2RenderingContext, vs: string, fs: string, label: string, names: readonly U[]) {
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
    const uniforms = {} as Record<U, WebGLUniformLocation>;
    for (const name of names) {
      const loc = gl.getUniformLocation(program, name);
      if (!loc) throw new GlError(`${label}: uniform ${name} not found (unused, so optimised away?)`);
      uniforms[name] = loc;
    }
    this.handle = program;
    this.uniforms = uniforms;
  }
}

export interface TextureSpec {
  readonly width: number;
  readonly height: number;
  readonly internalFormat: GLenum;
  readonly format: GLenum;
  readonly type: GLenum;
  readonly filter: GLenum;
}

/** Allocates a 2D texture with clamped edges and no mipmaps. */
export function createTexture(gl: WebGL2RenderingContext, spec: TextureSpec): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new GlError("could not allocate texture");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, spec.internalFormat, spec.width, spec.height, 0, spec.format, spec.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, spec.filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, spec.filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}
