/**
 * Light pass. Each triangle is one slice of a visibility polygon; the fragment
 * shader applies the same falloff and cone formula as `attenuation()` in
 * src/core/light.ts. The shadow itself needs no shader work at all: shadowed
 * pixels are simply never covered by the light's polygon.
 */
export const LIGHT_VS = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aCenter;
in float aRadius;
in vec3 aColor;
in vec2 aDirection;
in vec2 aCone;
uniform vec4 uView;
out vec2 vWorld;
flat out vec2 vCenter;
flat out float vRadius;
flat out vec3 vColor;
flat out vec2 vDirection;
flat out vec2 vCone;
void main() {
  vWorld = aPosition;
  vCenter = aCenter;
  vRadius = aRadius;
  vColor = aColor;
  vDirection = aDirection;
  vCone = aCone;
  gl_Position = vec4(aPosition * uView.xy + uView.zw, 0.0, 1.0);
}`;

export const LIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vWorld;
flat in vec2 vCenter;
flat in float vRadius;
flat in vec3 vColor;
flat in vec2 vDirection;
flat in vec2 vCone;
out vec4 outColor;
void main() {
  vec2 d = vWorld - vCenter;
  float d2 = dot(d, d);
  float k = clamp(1.0 - d2 / (vRadius * vRadius), 0.0, 1.0);
  float len = sqrt(d2);
  float c = len > 1e-4 ? dot(d / len, vDirection) : 1.0;
  float spot = smoothstep(vCone.y, vCone.x, c);
  outColor = vec4(vColor * (k * k) * spot, 1.0);
}`;

/** Full-screen triangle from gl_VertexID; no vertex buffer needed. */
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Composite: a procedural flagstone floor multiplied by the accumulated light,
 * then tone-mapped. Lighting is a multiply, so dark stays dark however bright
 * the floor colour is.
 */
export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uLight;
uniform vec2 uResolution;
uniform vec2 uWorld;
uniform float uExposure;
out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 world = vec2(uv.x, 1.0 - uv.y) * uWorld;
  // Offset every other row of flagstones by half a tile, like laid stone.
  vec2 cell = world / vec2(64.0, 40.0);
  cell.x += 0.5 * mod(floor(cell.y), 2.0);
  vec2 tile = floor(cell);
  vec2 f = fract(cell);
  float grout = step(0.035, f.x) * step(0.05, f.y);
  vec3 stone = mix(vec3(0.38, 0.36, 0.34), vec3(0.56, 0.52, 0.47), hash(tile));
  stone *= 0.88 + 0.12 * hash(floor(world / 5.0));
  vec3 albedo = mix(vec3(0.12, 0.11, 0.10), stone, grout);
  vec3 c = albedo * texture(uLight, uv).rgb;
  c = vec3(1.0) - exp(-c * uExposure);
  outColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

/** Flat-coloured shapes: wall tops, gems, actors, debug lines. */
export const SHAPE_VS = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aColor;
uniform vec4 uView;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = vec4(aPosition * uView.xy + uView.zw, 0.0, 1.0);
}`;

export const SHAPE_FS = /* glsl */ `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vColor;
}`;
