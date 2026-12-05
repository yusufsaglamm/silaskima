/**
 * WebGL 1.0 GLSL shaders for two-pass botanical point-cloud and luminous line rendering.
 * Synchronizes bloom-in convergence, gentle organic sway, and double-tap shimmer across both passes.
 */

export const POINT_VS = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aCol;
attribute float aSize;
attribute float aSeed;
attribute float aFlag;

uniform mat4 uMVP;
uniform float uTime;
uniform float uProgress;
uniform float uPulse;
uniform float uPointScale;

varying vec3 vCol;
varying float vAlpha;
varying float vFlag;

void main() {
  // Staggered cubic ease-out for poetic bloom-in convergence
  float delay = aSeed * 0.28;
  float localP = clamp((uProgress - delay) / 0.72, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - localP, 3.0);

  // Initial stardust spiral nebula position before converging to botanical pose
  float swirlAng = (1.0 - ease) * (3.6 + aSeed * 5.0);
  float ca = cos(swirlAng);
  float sa = sin(swirlAng);
  vec3 dispersed = vec3(
    aPos.x * ca - aPos.z * sa,
    aPos.y - (1.0 - ease) * (0.45 + aSeed * 0.4),
    aPos.x * sa + aPos.z * ca
  ) * (1.0 + (1.0 - ease) * 1.45);

  vec3 pos = mix(dispersed, aPos, ease);

  // Organic gentle breathing sway scaled by distance from stem root
  float distFromRoot = length(pos - vec3(-0.04, -1.32, -0.14));
  if (aFlag > 3.5) {
    // Floating ambient stardust motes drift softly in slow orbits
    pos.x += sin(uTime * 0.45 + aSeed * 18.0) * 0.07;
    pos.y += cos(uTime * 0.36 + aSeed * 14.0) * 0.08;
    pos.z += sin(uTime * 0.41 + aSeed * 21.0) * 0.06;
  } else {
    float swayAmt = 0.014 * smoothstep(0.2, 2.2, distFromRoot);
    pos.x += sin(uTime * 0.95 + pos.y * 1.6 + aSeed * 3.1) * swayAmt;
    pos.z += cos(uTime * 0.80 + pos.x * 1.8 + aSeed * 2.7) * swayAmt * 0.85;
  }

  // Double-tap radial shimmer wave
  float waveDist = abs(distFromRoot - uPulse * 2.6);
  float shimmer = (uPulse > 0.001 && uPulse < 1.0)
    ? exp(-waveDist * waveDist * 14.0) * (1.0 - uPulse)
    : 0.0;

  vec4 clip = uMVP * vec4(pos, 1.0);
  gl_Position = clip;

  float persp = 3.4 / max(0.85, clip.w);
  float moteTwinkle = aFlag > 3.5 ? (0.65 + 0.35 * sin(uTime * 1.8 + aSeed * 25.0)) : 1.0;
  gl_PointSize = clamp(aSize * uPointScale * persp * (0.55 + 0.45 * ease) * moteTwinkle, 1.0, 14.0);

  vec3 shimmerLift = vec3(0.32, 0.14, 0.38) * shimmer;
  vCol = aCol * (0.85 + 0.15 * ease) + shimmerLift;
  vAlpha = aFlag > 3.5
    ? ease * (0.28 + 0.40 * sin(uTime * 1.4 + aSeed * 31.0) * 0.5 + 0.25)
    : (0.45 + 0.55 * ease);
  vFlag = aFlag;
}
`;

export const POINT_FS = `
precision mediump float;

varying vec3 vCol;
varying float vAlpha;
varying float vFlag;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c);
  if (r2 > 0.25) discard;

  float falloff = vFlag > 3.5
    ? exp(-r2 * 18.0)
    : smoothstep(0.25, 0.015, r2);

  gl_FragColor = vec4(vCol, vAlpha * falloff);
}
`;

export const LINE_VS = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aCol;
attribute float aSeed;
attribute float aFlag;

uniform mat4 uMVP;
uniform float uTime;
uniform float uProgress;
uniform float uPulse;

varying vec3 vCol;
varying float vAlpha;

void main() {
  float delay = aSeed * 0.28;
  float localP = clamp((uProgress - delay) / 0.72, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - localP, 3.0);

  vec3 pos = aPos;
  float distFromRoot = length(pos - vec3(-0.04, -1.32, -0.14));

  if (aFlag < 1.5 || aFlag > 2.5) {
    // Match petal sway identically so whiskers stay attached to petal margins
    float swayAmt = 0.014 * smoothstep(0.2, 2.2, distFromRoot);
    pos.x += sin(uTime * 0.95 + pos.y * 1.6 + aSeed * 3.1) * swayAmt;
    pos.z += cos(uTime * 0.80 + pos.x * 1.8 + aSeed * 2.7) * swayAmt * 0.85;
  }

  float swirlAng = (1.0 - ease) * (3.6 + aSeed * 5.0);
  float ca = cos(swirlAng);
  float sa = sin(swirlAng);
  vec3 dispersed = vec3(
    pos.x * ca - pos.z * sa,
    pos.y - (1.0 - ease) * (0.45 + aSeed * 0.4),
    pos.x * sa + pos.z * ca
  ) * (1.0 + (1.0 - ease) * 1.45);
  pos = mix(dispersed, pos, ease);

  float waveDist = abs(distFromRoot - uPulse * 2.6);
  float shimmer = (uPulse > 0.001 && uPulse < 1.0)
    ? exp(-waveDist * waveDist * 14.0) * (1.0 - uPulse)
    : 0.0;

  gl_Position = uMVP * vec4(pos, 1.0);

  if (aFlag > 1.5 && aFlag < 2.5) {
    // Subtle spectral horizontal background threads
    float breath = 0.16 + 0.08 * sin(uTime * 0.7 + aSeed * 16.0);
    vCol = aCol;
    vAlpha = ease * breath;
  } else if (aFlag > 2.5) {
    // Delicate inner petal veins and filament lines
    vCol = aCol;
    vAlpha = ease * 0.24;
  } else {
    // Signature luminous lavender-white edge whiskers
    float twinkle = 0.82 + 0.18 * sin(uTime * 1.6 + aSeed * 22.0);
    vCol = aCol * twinkle + vec3(0.35, 0.22, 0.45) * shimmer;
    vAlpha = ease * (0.70 + 0.26 * shimmer);
  }
}
`;

export const LINE_FS = `
precision mediump float;

varying vec3 vCol;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(vCol, vAlpha);
}
`;
