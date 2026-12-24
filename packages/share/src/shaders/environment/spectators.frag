uniform sampler2D uMap;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  float a = (t.a - 0.5) / max(fwidth(t.a), 1e-5) + 0.5;
  if (a < 0.5) discard;
  vec3 c = t.rgb * mix(vec3(1.0), vTint, 0.6);
  gl_FragColor = vec4(c * uLight * vShade, 1.0);
  #include <fog_fragment>
}
