uniform sampler2D tDiffuse;
uniform float uVignette;
varying vec2 vUv;

// NOTE: three injects the tone-mapping and colour-space helpers into
// every ShaderMaterial itself (tonemapping_pars_fragment is added when
// the material renders straight to the canvas, colorspace_pars_fragment
// always). Including them again here is a redefinition error and the
// pass silently fails to compile — a black screen.

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec3 col = texture2D(tDiffuse, vUv).rgb;
  float l = luma(col);

  // Split tone: teal in the lows, warm in the highs.
  vec3 sh = vec3(0.8, 1.01, 1.13);
  vec3 hi = vec3(1.07, 1.0, 0.9);
  col *= mix(sh, hi, smoothstep(0.03, 0.55, l));

  // Gentle contrast S-curve.
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.2);

  // Lifted, slightly teal blacks.
  col = col * 0.988 + vec3(0.006, 0.0085, 0.011);

  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  float vig = smoothstep(0.18, 1.05, r2);
  col *= 1.0 - uVignette * vig * vig;

  // Renderer tone mapping and output encoding run in this pass.
  #ifdef TONE_MAPPING
  col = toneMapping(col);
  #endif
  gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
}
