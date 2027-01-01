import {
  GAUSSIAN_SHARPNESS,
  HEAT_RAMP,
  INVERSE_SQUARE_CORE,
  KERNELS,
  MAX_PER_PIXEL_BALLS,
  SHADING,
  STYLE_NAMES,
  WYVILL_REACH,
  WYVILL_SCALE,
  type KernelName,
  type Ramp,
} from "../core";

/**
 * GLSL ES 3.00 sources. Every function here is a port of a TypeScript
 * reference in src/core (kernels.ts, field.ts, shading.ts), and every
 * constant is interpolated from that reference so the two can't drift.
 */

/** Formats a number as a GLSL float literal (always with a decimal point). */
export function glslFloat(n: number): string {
  if (!Number.isFinite(n)) throw new RangeError(`cannot write ${n} as a GLSL float`);
  const s = String(n);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

function glslVec3(v: readonly number[]): string {
  return `vec3(${v.map(glslFloat).join(", ")})`;
}

/** Mirror of kernels.ts: kValue and kDValue for one kernel. */
export function kernelGlsl(name: KernelName): string {
  const k = KERNELS[name];
  const head = `const bool EXACT_SUPPORT = ${k.exactSupport};\n`;
  switch (name) {
    case "wyvill":
      return `${head}const float K_R2_SCALE = ${glslFloat(WYVILL_REACH * WYVILL_REACH)};
const float K_SCALE = ${glslFloat(WYVILL_SCALE)};
float kValue(float d2, float r2) {
  float q = 1.0 - d2 / (K_R2_SCALE * r2);
  return q > 0.0 ? K_SCALE * q * q * q : 0.0;
}
float kDValue(float d2, float r2) {
  float R2 = K_R2_SCALE * r2;
  float q = 1.0 - d2 / R2;
  return q > 0.0 ? -3.0 * K_SCALE * q * q / R2 : 0.0;
}
`;
    case "inverse-square":
      return `${head}const float K_CORE = ${glslFloat(INVERSE_SQUARE_CORE)};
float kValue(float d2, float r2) {
  return r2 / max(d2, K_CORE * r2);
}
float kDValue(float d2, float r2) {
  return d2 < K_CORE * r2 ? 0.0 : -r2 / (d2 * d2);
}
`;
    case "gaussian":
      return `${head}const float K_SHARPNESS = ${glslFloat(GAUSSIAN_SHARPNESS)};
float kValue(float d2, float r2) {
  return exp(K_SHARPNESS * (1.0 - d2 / r2));
}
float kDValue(float d2, float r2) {
  return -K_SHARPNESS / r2 * exp(K_SHARPNESS * (1.0 - d2 / r2));
}
`;
  }
}

/** A piecewise-linear ramp as a chain of mix() calls. */
export function rampGlsl(fn: string, ramp: Ramp): string {
  const s = ramp.stops;
  const lines = [`vec3 ${fn}(float t) {`, `  vec3 c = ${glslVec3(s[0]!.color)};`];
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1]!;
    const b = s[i]!;
    lines.push(`  c = mix(c, ${glslVec3(b.color)}, clamp((t - ${glslFloat(a.at)}) / ${glslFloat(b.at - a.at)}, 0.0, 1.0));`);
  }
  lines.push("  return c;", "}");
  return lines.join("\n");
}

function normalized(v: readonly [number, number, number]): number[] {
  const l = Math.hypot(v[0], v[1], v[2]);
  return v.map((x) => x / l);
}

export const STYLE_INDEX = Object.fromEntries(STYLE_NAMES.map((s, i) => [s, i])) as Record<(typeof STYLE_NAMES)[number], number>;

/** Mirror of shading.ts `shade` and `encodeGamma`. */
export const SHADING_GLSL = `uniform float u_threshold;
uniform int u_style;
uniform vec3 u_background;

const float GRADIENT_FLOOR = ${glslFloat(SHADING.gradientFloor)};
const float BEVEL = ${glslFloat(SHADING.bevel)};
const vec3 LIGHT = ${glslVec3(SHADING.light)};
const vec3 HALF_VECTOR = ${glslVec3(normalized([SHADING.light[0], SHADING.light[1], SHADING.light[2] + 1]))};
const float AMBIENT = ${glslFloat(SHADING.ambient)};
const float SPECULAR = ${glslFloat(SHADING.specular)};
const float SHININESS = ${glslFloat(SHADING.shininess)};
const float GLOW_RANGE = ${glslFloat(SHADING.glowRange)};
const float GLOW_STRENGTH = ${glslFloat(SHADING.glowStrength)};
const float OUTLINE_PX = ${glslFloat(SHADING.outlinePx)};
const float BAND_STEP = ${glslFloat(SHADING.bandStep)};
const float GAMMA = ${glslFloat(SHADING.gamma)};

${rampGlsl("heatRamp", HEAT_RAMP)}

vec3 shade(float value, vec2 g, vec3 color, float pixelSize) {
  float len = max(length(g), GRADIENT_FLOOR * u_threshold);
  // Signed distance to the surface (positive inside) and pixel coverage.
  float sd = (value - u_threshold) / len;
  float cov = clamp(0.5 + sd / pixelSize, 0.0, 1.0);
  // Bevel normal: sideways at the rim, facing the viewer BEVEL units inside.
  float edge = 1.0 - clamp(sd / BEVEL, 0.0, 1.0);
  vec2 nxy = -g / len * edge;
  vec3 n = vec3(nxy, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
  float nh = max(dot(n, HALF_VECTOR), 0.0);

  if (u_style == ${STYLE_INDEX.lava}) {
    float diffuse = max(dot(n, LIGHT), 0.0);
    float spec = SPECULAR * pow(nh, SHININESS);
    vec3 surface = color * (AMBIENT + (1.0 - AMBIENT) * diffuse) + spec;
    float glow = GLOW_STRENGTH * smoothstep((1.0 - GLOW_RANGE) * u_threshold, u_threshold, value);
    return mix(u_background + color * glow, surface, cov);
  }
  if (u_style == ${STYLE_INDEX.toon}) {
    float inner = clamp(sd / pixelSize - OUTLINE_PX + 0.5, 0.0, 1.0);
    float highlight = nh > 0.93 ? 0.45 : 0.0;
    return mix(u_background, mix(color * 0.15, color + highlight, inner), cov);
  }
  vec3 heat = heatRamp(clamp(value / (2.0 * u_threshold), 0.0, 1.0));
  float bandSize = BAND_STEP * u_threshold;
  float f = fract(value / bandSize);
  float bandPx = min(f, 1.0 - f) * bandSize / max(length(g), 1e-9) / pixelSize;
  float band = value > 0.0 && value < 2.0 * u_threshold ? 0.35 * clamp(1.0 - bandPx, 0.0, 1.0) : 0.0;
  vec3 banded = mix(heat, vec3(1.0), band);
  return mix(banded, vec3(1.0), clamp(1.5 - abs(sd) / pixelSize, 0.0, 1.0));
}

vec3 encodeGamma(vec3 c) {
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / GAMMA));
}
`;

/** Full-screen triangle from gl_VertexID; no vertex buffer needed. */
export const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * u_view = (viewport left, viewport bottom, viewport height, pixels per unit)
 * in device pixels, so gl_FragCoord (y up) maps to world space (y down).
 */
const WORLD_FROM_FRAGCOORD = `vec2 worldFromFragCoord(vec4 view) {
  return vec2(gl_FragCoord.x - view.x, view.z - (gl_FragCoord.y - view.y)) / view.w;
}`;

export const PER_PIXEL_UNIFORMS = ["u_balls", "u_count", "u_view", "u_threshold", "u_style", "u_background"] as const;

/** Gather: one pass, every pixel loops over every ball. Mirror of field.ts `sampleField`. */
export function perPixelFs(kernel: KernelName): string {
  return `#version 300 es
precision highp float;
precision highp int;

const int MAX_BALLS = ${MAX_PER_PIXEL_BALLS};
uniform vec4 u_balls[MAX_BALLS * 2];
uniform int u_count;
uniform vec4 u_view;
out vec4 o_color;

${kernelGlsl(kernel)}
${SHADING_GLSL}
${WORLD_FROM_FRAGCOORD}

void main() {
  vec2 world = worldFromFragCoord(u_view);
  float value = 0.0;
  vec2 grad = vec2(0.0);
  vec3 colorSum = vec3(0.0);
  float colorWeight = 0.0;
  for (int i = 0; i < MAX_BALLS; i++) {
    if (i >= u_count) break;
    vec4 ball = u_balls[2 * i];       // x, y, radius, weight
    vec4 extra = u_balls[2 * i + 1];  // r, g, b, support radius
    vec2 d = world - ball.xy;
    float d2 = dot(d, d);
    if (!EXACT_SUPPORT && d2 > extra.w * extra.w) continue;
    float r2 = ball.z * ball.z;
    float v = ball.w * kValue(d2, r2);
    value += v;
    grad += 2.0 * ball.w * kDValue(d2, r2) * d;
    if (v > 0.0) {
      colorSum += v * extra.rgb;
      colorWeight += v;
    }
  }
  vec3 color = colorWeight > 0.0 ? colorSum / colorWeight : vec3(0.0);
  o_color = vec4(encodeGamma(shade(value, grad, color, 1.0 / u_view.w)), 1.0);
}
`;
}

export const SPLAT_UNIFORMS = ["u_world"] as const;

/** Scatter, vertex stage: one quad per ball instance, sized to its support. */
export const SPLAT_VS = `#version 300 es
layout(location = 0) in vec4 a_ball;   // x, y, radius, weight
layout(location = 1) in vec4 a_extra;  // r, g, b, support radius
uniform vec2 u_world;                  // world size covered by the field texture
out vec2 v_world;
flat out vec4 v_ball;
flat out vec4 v_extra;

void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 world = a_ball.xy + corner * a_extra.w;
  v_world = world;
  v_ball = a_ball;
  v_extra = a_extra;
  gl_Position = vec4(world.x / u_world.x * 2.0 - 1.0, 1.0 - world.y / u_world.y * 2.0, 0.0, 1.0);
}
`;

/**
 * Scatter, fragment stage: writes one ball's value, gradient and colour
 * weight; additive blending sums them into two RGBA16F targets.
 */
export function splatFs(kernel: KernelName): string {
  return `#version 300 es
precision highp float;

in vec2 v_world;
flat in vec4 v_ball;
flat in vec4 v_extra;
layout(location = 0) out vec4 o_field;  // value, d/dx, d/dy, unused
layout(location = 1) out vec4 o_color;  // Σ v·rgb, Σ v (positive contributions only)

${kernelGlsl(kernel)}

void main() {
  vec2 d = v_world - v_ball.xy;
  float d2 = dot(d, d);
  if (d2 > v_extra.w * v_extra.w) discard;
  float r2 = v_ball.z * v_ball.z;
  float v = v_ball.w * kValue(d2, r2);
  o_field = vec4(v, 2.0 * v_ball.w * kDValue(d2, r2) * d, 0.0);
  float w = max(v, 0.0);
  o_color = vec4(v_extra.rgb * w, w);
}
`;
}

export const COMPOSITE_UNIFORMS = ["u_field", "u_colors", "u_view", "u_threshold", "u_style", "u_background"] as const;

/** Second splat pass: read the summed field back per pixel and shade it. */
export const COMPOSITE_FS = `#version 300 es
precision highp float;

uniform highp sampler2D u_field;
uniform highp sampler2D u_colors;
uniform vec4 u_view;
out vec4 o_color;

${SHADING_GLSL}

void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy - u_view.xy);
  vec4 field = texelFetch(u_field, texel, 0);
  vec4 colors = texelFetch(u_colors, texel, 0);
  vec3 color = colors.a > 0.0 ? colors.rgb / colors.a : vec3(0.0);
  o_color = vec4(encodeGamma(shade(field.x, field.yz, color, 1.0 / u_view.w)), 1.0);
}
`;
