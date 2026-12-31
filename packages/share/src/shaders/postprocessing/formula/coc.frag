uniform sampler2D tDiffuse;
uniform vec2 uTexel; // full-res texel
varying vec2 vUv;
/*__DEPTH_GLSL__*/
/*__COC_GLSL__*/

float coc(float z) {
  return coc(z, 1.0 / uTexel.y);
}

void main() {
  // Downsample 2x2 taking the most extreme CoC, dilating the near field so foreground blur bleeds over the focal plane.
  vec3 col = vec3(0.0);
  float near = 0.0,
    far = 0.0;
  for (int y = 0; y < 2; y++) {
    for (int x = 0; x < 2; x++) {
      vec2 u = vUv + (vec2(float(x), float(y)) - 0.5) * uTexel;
      col += texture(tDiffuse, u).rgb;
      float c = coc(linearDepth(u));
      near = min(near, c);
      far = max(far, c);
    }
  }
  float c = abs(near) > far ? near : far;
  gl_FragColor = vec4(col * 0.25, c / uMaxCoC);
}
