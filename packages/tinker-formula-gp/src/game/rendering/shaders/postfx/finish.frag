uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uSharpen;
uniform float uVignette;
uniform float uGrain;
uniform float uGrainScale;
varying vec2 vUv;
/*__LUMA_GLSL__*/

/*__LENS_RAIN_GLSL__*/

#ifdef USE_FXAA
/*__FXAA_GLSL__*/
#endif

void main() {
  #ifdef USE_FXAA
  vec3 col = ApplyFXAA(tDiffuse, uTexel, vUv).rgb;
  #else
  vec3 e = texture(tDiffuse, vUv).rgb;
  vec3 col = e;

  if (uSharpen > 0.001) {
    // AMD CAS: contrast-adaptive, so flat sky stays clean and edges crisp.
    vec3 n = texture(tDiffuse, vUv + vec2(0.0, -uTexel.y)).rgb;
    vec3 s = texture(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
    vec3 w = texture(tDiffuse, vUv + vec2(-uTexel.x, 0.0)).rgb;
    vec3 ea = texture(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
    vec3 mn = min(min(min(n, s), min(w, ea)), e);
    vec3 mx = max(max(max(n, s), max(w, ea)), e);
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
    vec3 wgt = -amp * (uSharpen * 0.2);
    col = clamp((e + (n + s + w + ea) * wgt) / (1.0 + 4.0 * wgt), 0.0, 1.0);
  }

  #endif
  col = applyLensRain(col);

  // Vignette: cos^4 falloff, aspect-correct so it is not an oval on 16:9.
  vec2 vc = (vUv - 0.5) * vec2(uAspect / 1.7778, 1.0);
  float r2 = dot(vc, vc);
  col *= clamp(
    1.0 - uVignette * r2 * 2.2 - uVignette * r2 * r2 * 1.6,
    0.0,
    1.0
  );

  // Grain is scaled by exposure and weighted into the shadows where film grain lives.
  float l = luma(col);
  float g = hash(vUv * 1131.0 + fract(uTime * 3.7) * 271.0) - 0.5;
  float g2 = hash(vUv.yx * 733.0 + fract(uTime * 2.1) * 97.0) - 0.5;
  col +=
    (g * 0.75 + g2 * 0.25) * uGrain * uGrainScale * (0.3 + 0.7 * (1.0 - l));

  // Ordered dither kills 8-bit banding in the sky gradient.
  float d = hash(floor(vUv / uTexel) * 0.017) - 0.5;
  col += d / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
