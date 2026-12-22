import { BEAM_SIGMA_BRIGHT, BEAM_SIGMA_DARK, GAMMA, GLOW_GAIN, GLOW_TAPS } from "../core";

/**
 * GLSL ES 3.00 sources. The CRT and sharp-bilinear functions are ports of
 * core/crt.ts and core/filtering.ts; their constants are interpolated from the
 * TypeScript so the two can't drift apart.
 */

const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** One triangle that covers the whole viewport; no vertex buffer needed. */
export const FULLSCREEN_VS = `#version 300 es
const vec2 CORNERS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(CORNERS[gl_VertexID], 0.0, 1.0);
}`;

/**
 * Pass 1: palette indices → colours, at the virtual resolution. Row y of the
 * palette texture is scanline y's palette (see core/rasterPalette.ts).
 */
export const PALETTE_FS = `#version 300 es
precision highp float;
precision highp usampler2D;
uniform usampler2D u_indices;
uniform sampler2D u_palette;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  uint index = texelFetch(u_indices, p, 0).r;
  outColor = texelFetch(u_palette, ivec2(int(index), p.y), 0);
}`;

/** Shared by the present passes: where this fragment is, in top-down viewport pixels. */
const PRESENT_COMMON = `
uniform sampler2D u_source;
uniform vec2 u_sourceSize;
// x, y (GL, bottom-left), width, height of the viewport in device pixels
uniform vec4 u_view;
out vec4 outColor;
vec2 outputPixel() {
  vec2 p = gl_FragCoord.xy - u_view.xy;
  return vec2(p.x, u_view.w - p.y);
}`;

/** Pass 2a: nearest neighbour, using the same sample-at-pixel-centre rule as core/scaling.ts. */
export const NEAREST_FS = `#version 300 es
precision highp float;
${PRESENT_COMMON}
void main() {
  vec2 texel = floor(outputPixel() / u_view.zw * u_sourceSize);
  outColor = texelFetch(u_source, ivec2(texel), 0);
}`;

const SHARP_COORD = `
vec2 sharpCoord(vec2 t, vec2 pixelsPerTexel) {
  vec2 scale = max(vec2(1.0), pixelsPerTexel);
  vec2 base = floor(t);
  vec2 offset = t - base - 0.5;
  vec2 flat_ = 0.5 - 0.5 / scale;
  return base + 0.5 + (offset - clamp(offset, -flat_, flat_)) * scale;
}`;

/** Pass 2b: sharp bilinear. The source texture is LINEAR; sharpCoord decides how much it blends. */
export const SHARP_FS = `#version 300 es
precision highp float;
${PRESENT_COMMON}
${SHARP_COORD}
void main() {
  vec2 t = outputPixel() / u_view.zw * u_sourceSize;
  vec2 st = sharpCoord(t, u_view.zw / u_sourceSize);
  outColor = texture(u_source, st / u_sourceSize);
}`;

const GLOW_RADIUS = (GLOW_TAPS.length - 1) / 2;
const GLOW_TOTAL = GLOW_TAPS.reduce((a, b) => a + b, 0);

/** Pass 2c: the CRT. A port of shadeCrt in core/crt.ts. */
export const CRT_FS = `#version 300 es
precision highp float;
${PRESENT_COMMON}
${SHARP_COORD}
uniform float u_curvature;
uniform float u_scanlines;
uniform int u_maskKind;      // index into MASK_KINDS: 0 none, 1 aperture, 2 slot
uniform float u_maskStrength;
uniform float u_vignette;
uniform float u_glow;
uniform float u_brightness;

const float GAMMA = ${f(GAMMA)};
const float SIGMA_DARK = ${f(BEAM_SIGMA_DARK)};
const float SIGMA_BRIGHT = ${f(BEAM_SIGMA_BRIGHT)};
const float GLOW_GAIN = ${f(GLOW_GAIN)};
const int GLOW_RADIUS = ${GLOW_RADIUS};
const float GLOW_TAPS[${GLOW_TAPS.length}] = float[${GLOW_TAPS.length}](${GLOW_TAPS.map(f).join(", ")});
const float GLOW_TOTAL = ${f(GLOW_TOTAL)};

vec2 barrel(vec2 uv) {
  vec2 c = uv * 2.0 - 1.0;
  float k = (1.0 + u_curvature * dot(c, c)) / (1.0 + u_curvature);
  return (c * k + 1.0) * 0.5;
}

vec3 fetchLinear(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(u_sourceSize) - 1);
  return pow(texelFetch(u_source, p, 0).rgb, vec3(GAMMA));
}

vec3 sampleRow(int row, float x) {
  float left = floor(x - 0.5);
  float t = x - 0.5 - left;
  return mix(fetchLinear(ivec2(int(left), row)), fetchLinear(ivec2(int(left) + 1, row)), t);
}

float beamWeight(float d, float luminance) {
  float nearest = step(-0.5, d) * (1.0 - step(0.5, d));
  float sigma = mix(SIGMA_DARK, SIGMA_BRIGHT, clamp(luminance, 0.0, 1.0));
  float z = d / sigma;
  return mix(nearest, exp(-0.5 * z * z), u_scanlines);
}

vec3 maskWeights(ivec2 p) {
  if (u_maskKind == 0 || u_maskStrength == 0.0) return vec3(1.0);
  float dim = 1.0 - u_maskStrength;
  if (u_maskKind == 2) {
    int offset = (p.x / 3) % 2 == 1 ? 2 : 0;
    if ((p.y + offset) % 4 == 0) return vec3(dim);
  }
  int phase = p.x % 3;
  return vec3(phase == 0 ? 1.0 : dim, phase == 1 ? 1.0 : dim, phase == 2 ? 1.0 : dim);
}

float vignetteFactor(vec2 uv) {
  float f = max(0.0, 16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y));
  return 1.0 - u_vignette * (1.0 - pow(f, 0.25));
}

void main() {
  vec2 pix = outputPixel();
  vec2 uv = pix / u_view.zw;
  vec2 s = barrel(uv);
  if (any(lessThan(s, vec2(0.0))) || any(greaterThan(s, vec2(1.0)))) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 st = s * u_sourceSize;
  float x = sharpCoord(st, u_view.zw / u_sourceSize).x;

  vec3 acc = vec3(0.0);
  int rowA = int(floor(st.y - 0.5));
  for (int i = 0; i < 2; i++) {
    int row = rowA + i;
    vec3 c = sampleRow(row, x);
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    acc += c * beamWeight(st.y - (float(row) + 0.5), lum);
  }

  if (u_glow > 0.0) {
    ivec2 centre = ivec2(floor(st));
    for (int k = 0; k < ${GLOW_TAPS.length}; k++) {
      acc += fetchLinear(centre + ivec2(k - GLOW_RADIUS, 0)) * (GLOW_TAPS[k] * u_glow * GLOW_GAIN / GLOW_TOTAL);
    }
  }

  vec3 mask = maskWeights(ivec2(floor(pix)));
  vec3 lit = clamp(acc * mask * (u_brightness * vignetteFactor(uv)), 0.0, 1.0);
  outColor = vec4(pow(lit, vec3(1.0 / GAMMA)), 1.0);
}`;
