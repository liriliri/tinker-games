uniform sampler2D tDiffuse;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  // 13-tap "dual filter" downsample: no aliasing crawl, no box artefacts.
  vec3 a = texture(tDiffuse, vUv + uTexel * vec2(-2.0, 2.0)).rgb;
  vec3 b = texture(tDiffuse, vUv + uTexel * vec2(0.0, 2.0)).rgb;
  vec3 c = texture(tDiffuse, vUv + uTexel * vec2(2.0, 2.0)).rgb;
  vec3 d = texture(tDiffuse, vUv + uTexel * vec2(-2.0, 0.0)).rgb;
  vec3 e = texture(tDiffuse, vUv).rgb;
  vec3 f = texture(tDiffuse, vUv + uTexel * vec2(2.0, 0.0)).rgb;
  vec3 g = texture(tDiffuse, vUv + uTexel * vec2(-2.0, -2.0)).rgb;
  vec3 h = texture(tDiffuse, vUv + uTexel * vec2(0.0, -2.0)).rgb;
  vec3 i = texture(tDiffuse, vUv + uTexel * vec2(2.0, -2.0)).rgb;
  vec3 j = texture(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  vec3 k = texture(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  vec3 l = texture(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  vec3 m = texture(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  vec3 o = (j + k + l + m) * 0.125;
  o += (a + b + d + e) * 0.03125;
  o += (b + c + e + f) * 0.03125;
  o += (d + e + g + h) * 0.03125;
  o += (e + f + h + i) * 0.03125;
  gl_FragColor = vec4(o, 1.0);
}
