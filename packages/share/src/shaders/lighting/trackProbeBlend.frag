uniform sampler2D uProbeA;
uniform sampler2D uProbeB;
uniform float uMix;
uniform float uGain;
varying vec2 vUv;

void main() {
  vec4 a = texture(uProbeA, vUv);
  vec4 b = texture(uProbeB, vUv);
  vec3 col = mix(a.rgb, b.rgb, uMix) * uGain;
  // Soft HDR shoulder prevents close white walls & floodlight halos from inflating diffuse IBL.
  float peak = max(col.r, max(col.g, col.b));
  if (peak > 1.65) {
    col *= (1.65 + (peak - 1.65) / (1.0 + (peak - 1.65) * 0.38)) / peak;
  }
  gl_FragColor = vec4(col, 1.0);
}
