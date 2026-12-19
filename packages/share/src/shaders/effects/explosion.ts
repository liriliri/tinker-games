import { defineShader } from '../defineShader'
import shaders from './shaders'

const PARTICLE_VERT = /* glsl */ `
attribute vec3 iPos;
attribute float iSize;
attribute float iRot;
attribute vec4 iCol;
attribute vec4 iMisc;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
void main() {
  vUv = uv;
  vCol = iCol;
  vMisc = iMisc;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iRot);
  float s = sin(iRot);
  mv.xy += mat2(c, s, -s, c) * position.xy * iSize;
  gl_Position = projectionMatrix * mv;
}
`

const PARTICLE_FRAG = /* glsl */ `
uniform vec3 uSunV;
uniform float uTime;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 x) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
    mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  return vn(p) * 0.5 + vn(p * 2.03 + 1.7) * 0.3 + vn(p * 4.01 + 3.1) * 0.2;
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  float type = vMisc.x;
  float age = vMisc.y;
  float seed = vMisc.z;
  vec4 c = vCol;
  if (type < 0.5) {
    // Lit soft smoke / dust — noise-warped disc, not a hard sphere.
    if (r2 > 1.0) discard;
    float n = fbm(p * 1.7 + seed * 13.1 + vec2(0.0, age * 0.8));
    float a = smoothstep(1.0, 0.2, r2 + (n - 0.5) * 0.95);
    vec3 nn = normalize(vec3(p * 0.9, sqrt(max(0.0, 1.0 - r2))));
    float l = 0.38 + 0.85 * max(0.0, dot(nn, uSunV)) + 0.15 * nn.y;
    gl_FragColor = vec4(c.rgb * l * (0.7 + 0.6 * n), c.a * a);
  } else if (type < 1.5) {
    // Soft fire puff.
    if (r2 > 1.0) discard;
    float n = fbm(p * 2.3 + seed * 7.3 - vec2(0.0, uTime * 1.7));
    float a = smoothstep(1.0, 0.0, r2 + (n - 0.5) * 1.2);
    vec3 col = mix(c.rgb, c.rgb * vec3(1.4, 1.25, 1.0) * 1.8, a * a);
    gl_FragColor = vec4(col, a * c.a);
  } else {
    // Soft glow halo.
    float a = exp(-r2 * 4.5);
    gl_FragColor = vec4(c.rgb, a * c.a);
  }
}
`

export const explosion = defineShader({
  ...shaders.explosion,
  vertexShader: PARTICLE_VERT,
  fragmentShader: PARTICLE_FRAG,
})

export default shaders.explosion
