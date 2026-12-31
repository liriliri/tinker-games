uniform sampler2D tDiffuse; // full res sharp
uniform sampler2D tBokeh; // half res blurred (a = coc)
uniform vec2 uTexel;
varying vec2 vUv;
/*__DEPTH_GLSL__*/
/*__COC_GLSL__*/

// Blend with the pixel's own full-res CoC recomputed from depth: a bilinear fetch
// of the half-res bokeh CoC would cross-fade sharp road into blur. Near field is
// the exception: out-of-focus foreground spills forward over sharp geometry.
void main() {
  vec3 sharp = texture(tDiffuse, vUv).rgb;
  vec4 blur = texture(tBokeh, vUv);
  float own = coc(linearDepth(vUv), 1.0 / uTexel.y);
  float sampled = blur.a * uMaxCoC;
  float radius = sampled < -0.5 ? max(abs(sampled), abs(own)) : abs(own);
  float m = smoothstep(1.0, 3.0, radius);
  gl_FragColor = vec4(mix(sharp, blur.rgb, m), 1.0);
}
