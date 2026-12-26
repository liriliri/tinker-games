uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uScatter; // per-level energy weight; see the note in render()
varying vec2 vUv;
void main() {
  vec2 r = uTexel * uRadius;
  vec3 s = texture(tDiffuse, vUv + vec2(-r.x, r.y)).rgb;
  s += texture(tDiffuse, vUv + vec2(0.0, r.y)).rgb * 2.0;
  s += texture(tDiffuse, vUv + vec2(r.x, r.y)).rgb;
  s += texture(tDiffuse, vUv + vec2(-r.x, 0.0)).rgb * 2.0;
  s += texture(tDiffuse, vUv).rgb * 4.0;
  s += texture(tDiffuse, vUv + vec2(r.x, 0.0)).rgb * 2.0;
  s += texture(tDiffuse, vUv + vec2(-r.x, -r.y)).rgb;
  s += texture(tDiffuse, vUv + vec2(0.0, -r.y)).rgb * 2.0;
  s += texture(tDiffuse, vUv + vec2(r.x, -r.y)).rgb;
  gl_FragColor = vec4(s * 0.0625 * uScatter, 1.0);
}
