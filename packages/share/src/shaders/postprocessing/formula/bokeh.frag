uniform sampler2D tDiffuse; // half-res colour + coc in alpha
uniform vec2 uTexel; // half-res texel
uniform float uMaxCoC; // pixels, half-res
varying vec2 vUv;

#define TAPS 28

void main() {
  vec4 centre = texture(tDiffuse, vUv);
  float coc = centre.a;
  float radius = abs(coc) * uMaxCoC;
  if (radius < 0.6) {
    gl_FragColor = centre;
    return;
  }

  // Tap count follows radius: the always-on far field needs only ~1.3 px of
  // half-res blur, where 28 golden-angle taps are wasteful.
  int taps = int(clamp(radius * 3.5, 6.0, float(TAPS)));

  vec3 sum = centre.rgb;
  float wsum = 1.0;
  const float GA = 2.39996323;
  for (int i = 0; i < TAPS; i++) {
    if (i >= taps) break;
    float t = (float(i) + 0.5) / float(taps);
    float r = sqrt(t);
    float a = float(i) * GA;
    float dist = r * radius;
    vec2 o = vec2(cos(a), sin(a)) * dist;
    vec4 s = texture(tDiffuse, vUv + o * uTexel);
    // A sample only contributes if its own CoC reaches this pixel.
    float sr = abs(s.a) * uMaxCoC;
    float w = clamp((sr - dist) * 0.5 + 1.0, 0.0, 1.0);
    // Near-field samples always spill forward.
    w = max(w, s.a < -0.02 ? clamp(sr - dist + 1.0, 0.0, 1.0) : 0.0);
    sum += s.rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(sum / wsum, coc);
}
