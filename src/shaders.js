/**
 * WebGL 1.0 GLSL shaders for:
 * - Two-pass botanical point-cloud and luminous line rendering
 * - 3D touch stardust trail sparks
 * - Multi-pass selective Bloom post-processing (bright extract, separable Gaussian blur, composite)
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
  float delay = aSeed * 0.28;
  float localP = clamp((uProgress - delay) / 0.72, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - localP, 3.0);

  // Swirling stardust nebula before converging into the botanical pose
  float swirlAng = (1.0 - ease) * (3.8 + aSeed * 5.2);
  float ca = cos(swirlAng);
  float sa = sin(swirlAng);
  vec3 dispersed = vec3(
    aPos.x * ca - aPos.z * sa,
    aPos.y - (1.0 - ease) * (0.35 + aSeed * 0.35),
    aPos.x * sa + aPos.z * ca
  ) * (0.72 + (1.0 - ease) * 0.95);

  vec3 pos = mix(dispersed, aPos, ease);

  float distFromRoot = length(pos - vec3(-0.04, -1.28, -0.14));
  if (aFlag > 3.5) {
    pos.x += sin(uTime * 0.45 + aSeed * 18.0) * 0.07;
    pos.y += cos(uTime * 0.36 + aSeed * 14.0) * 0.08;
    pos.z += sin(uTime * 0.41 + aSeed * 21.0) * 0.06;
  } else {
    float swayAmt = 0.014 * smoothstep(0.2, 2.2, distFromRoot);
    pos.x += sin(uTime * 0.95 + pos.y * 1.6 + aSeed * 3.1) * swayAmt;
    pos.z += cos(uTime * 0.80 + pos.x * 1.8 + aSeed * 2.7) * swayAmt * 0.85;
  }

  float waveDist = abs(distFromRoot - uPulse * 2.6);
  float shimmer = (uPulse > 0.001 && uPulse < 1.0)
    ? exp(-waveDist * waveDist * 14.0) * (1.0 - uPulse)
    : 0.0;

  vec4 clip = uMVP * vec4(pos, 1.0);
  gl_Position = clip;

  float persp = 3.4 / max(0.85, clip.w);
  float moteTwinkle = aFlag > 3.5 ? (0.65 + 0.35 * sin(uTime * 1.8 + aSeed * 25.0)) : 1.0;
  float idleSparkle = mix(0.65 + 0.35 * sin(uTime * 1.5 + aSeed * 19.0), 1.0, ease);
  gl_PointSize = clamp(aSize * uPointScale * persp * (0.58 + 0.42 * ease) * moteTwinkle * idleSparkle, 1.0, 14.0);

  vec3 shimmerLift = vec3(0.32, 0.14, 0.38) * shimmer;
  vCol = aCol * (0.85 + 0.15 * ease) + shimmerLift;
  vAlpha = aFlag > 3.5
    ? ease * (0.28 + 0.40 * sin(uTime * 1.4 + aSeed * 31.0) * 0.5 + 0.25)
    : (0.48 + 0.52 * ease);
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
  float distFromRoot = length(pos - vec3(-0.04, -1.28, -0.14));

  if (aFlag < 1.5 || aFlag > 2.5) {
    float swayAmt = 0.014 * smoothstep(0.2, 2.2, distFromRoot);
    pos.x += sin(uTime * 0.95 + pos.y * 1.6 + aSeed * 3.1) * swayAmt;
    pos.z += cos(uTime * 0.80 + pos.x * 1.8 + aSeed * 2.7) * swayAmt * 0.85;
  }

  float swirlAng = (1.0 - ease) * (3.8 + aSeed * 5.2);
  float ca = cos(swirlAng);
  float sa = sin(swirlAng);
  vec3 dispersed = vec3(
    pos.x * ca - pos.z * sa,
    pos.y - (1.0 - ease) * (0.35 + aSeed * 0.35),
    pos.x * sa + pos.z * ca
  ) * (0.72 + (1.0 - ease) * 0.95);
  pos = mix(dispersed, pos, ease);

  float waveDist = abs(distFromRoot - uPulse * 2.6);
  float shimmer = (uPulse > 0.001 && uPulse < 1.0)
    ? exp(-waveDist * waveDist * 14.0) * (1.0 - uPulse)
    : 0.0;

  gl_Position = uMVP * vec4(pos, 1.0);

  if (aFlag > 1.5 && aFlag < 2.5) {
    float breath = 0.16 + 0.08 * sin(uTime * 0.7 + aSeed * 16.0);
    vCol = aCol;
    vAlpha = ease * breath;
  } else if (aFlag > 2.5) {
    vCol = aCol;
    vAlpha = ease * 0.24;
  } else {
    float twinkle = 0.82 + 0.18 * sin(uTime * 1.6 + aSeed * 22.0);
    vCol = aCol * twinkle + vec3(0.35, 0.22, 0.45) * shimmer;
    vAlpha = ease * (0.72 + 0.24 * shimmer);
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

export const TRAIL_VS = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aCol;
attribute float aLife;
attribute float aSize;

uniform mat4 uMVP;
uniform float uPointScale;

varying vec3 vCol;
varying float vLife;

void main() {
  vec4 clip = uMVP * vec4(aPos, 1.0);
  gl_Position = clip;
  float persp = 3.4 / max(0.85, clip.w);
  gl_PointSize = clamp(aSize * uPointScale * persp * (0.4 + 0.6 * aLife), 1.0, 18.0);
  vCol = aCol;
  vLife = clamp(aLife, 0.0, 1.0);
}
`;

export const TRAIL_FS = `
precision mediump float;

varying vec3 vCol;
varying float vLife;

void main() {
  if (vLife <= 0.01) discard;
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c);
  if (r2 > 0.25) discard;
  float core = exp(-r2 * 16.0);
  gl_FragColor = vec4(vCol, vLife * core * 0.9);
}
`;

export const QUAD_VS = `
precision mediump float;

attribute vec2 aPos;
varying vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const BRIGHT_FS = `
precision mediump float;

uniform sampler2D uTex;
uniform float uThreshold;

varying vec2 vUv;

void main() {
  vec3 col = texture2D(uTex, vUv).rgb;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // Preserve lavender-white whiskers, hot-pink rims & warm anthers while keeping dark spots un-bloomed
  float maxChan = max(col.r, max(col.g, col.b));
  float energy = mix(lum, maxChan, 0.42);
  float contrib = smoothstep(uThreshold, uThreshold + 0.36, energy);
  gl_FragColor = vec4(col * contrib, 1.0);
}
`;

export const BLUR_FS = `
precision mediump float;

uniform sampler2D uTex;
uniform vec2 uDir;

varying vec2 vUv;

void main() {
  vec3 sum = texture2D(uTex, vUv).rgb * 0.227027;
  sum += texture2D(uTex, clamp(vUv + uDir * 1.384615, 0.0, 1.0)).rgb * 0.1945946;
  sum += texture2D(uTex, clamp(vUv - uDir * 1.384615, 0.0, 1.0)).rgb * 0.1945946;
  sum += texture2D(uTex, clamp(vUv + uDir * 3.230769, 0.0, 1.0)).rgb * 0.1216216;
  sum += texture2D(uTex, clamp(vUv - uDir * 3.230769, 0.0, 1.0)).rgb * 0.1216216;
  gl_FragColor = vec4(sum, 1.0);
}
`;

export const COMPOSITE_FS = `
precision mediump float;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uStrength;

varying vec2 vUv;

void main() {
  vec3 scene = texture2D(uScene, vUv).rgb;
  vec3 bloom = texture2D(uBloom, vUv).rgb;
  vec3 combined = scene + bloom * uStrength;
  // Soft-knee highlight roll-off preserves pure #000000 black and keeps bright tips silky
  vec3 mapped = combined / (1.0 + max(vec3(0.0), combined - 0.88) * 0.48);
  gl_FragColor = vec4(mapped, 1.0);
}
`;
