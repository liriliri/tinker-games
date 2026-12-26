uniform sampler2D tTile;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec2 best = vec2(0.0);
  float bestLen = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 v = texture(tTile, vUv + vec2(float(x), float(y)) * uTexel).xy;
      float l = dot(v, v);
      if (l > bestLen) {
        bestLen = l;
        best = v;
      }
    }
  }
  gl_FragColor = vec4(best, 0.0, 1.0);
}
