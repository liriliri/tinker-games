uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uExposure; // single exposure shared with the composite
uniform float uThreshold; // EXPOSED units: 1.0 == diffuse white
uniform float uKnee;
uniform float uClamp; // firefly ceiling, EXPOSED units
varying vec2 vUv;
/*__LUMA_GLSL__*/

// Everything bloom sees is already exposed, so threshold and firefly clamp are
// relative to the tone-map white point; the soft Reinhard knee avoids a flat sun disc.
vec3 fetch(vec2 uv) {
  vec3 c = max(texture(tDiffuse, uv).rgb, vec3(0.0)) * uExposure;
  float m = max(c.r, max(c.g, c.b));
  // m -> m / (1 + m/clamp): identity for small m, asymptotic to uClamp.
  float soft = m / (1.0 + m / uClamp);
  return c * (soft / max(m, 1e-5));
}

void main() {
  // Karis average over 2x2: weight each sample by 1/(1+luma) so one firefly
  // cannot dominate the mip chain.
  vec3 s0 = fetch(vUv + vec2(-uTexel.x, -uTexel.y));
  vec3 s1 = fetch(vUv + vec2(uTexel.x, -uTexel.y));
  vec3 s2 = fetch(vUv + vec2(-uTexel.x, uTexel.y));
  vec3 s3 = fetch(vUv + vec2(uTexel.x, uTexel.y));
  float w0 = 1.0 / (1.0 + luma(s0));
  float w1 = 1.0 / (1.0 + luma(s1));
  float w2 = 1.0 / (1.0 + luma(s2));
  float w3 = 1.0 / (1.0 + luma(s3));
  vec3 c = (s0 * w0 + s1 * w1 + s2 * w2 + s3 * w3) / (w0 + w1 + w2 + w3);

  // Soft-knee threshold (Jimenez): smooth quadratic shoulder instead of a hard cut.
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contribution = max(soft, br - uThreshold) / max(br, 1e-4);
  gl_FragColor = vec4(c * contribution, 1.0);
}
