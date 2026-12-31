uniform sampler2D tVelocity;
uniform vec2 uTexel;
uniform vec2 uDir; // (1,0) or (0,1)
uniform int uSteps;
varying vec2 vUv;
void main() {
  vec2 best = vec2(0.0);
  float bestLen = 0.0;
  for (int i = 0; i < 64; i++) {
    if (i >= uSteps) break;
    vec2 u = vUv + (float(i) - float(uSteps) * 0.5 + 0.5) * uDir * uTexel;
    vec2 v = texture(tVelocity, u).xy;
    float l = dot(v, v);
    if (l > bestLen) {
      bestLen = l;
      best = v;
    }
  }
  gl_FragColor = vec4(best, 0.0, 1.0);
}
