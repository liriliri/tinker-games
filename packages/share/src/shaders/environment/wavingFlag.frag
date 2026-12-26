uniform sampler2D uMap;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vNrm;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  vec3 L = normalize(vec3(-0.42, 0.52, 0.74));
  float nl = abs(dot(normalize(vNrm), L));
  float nl2 = nl * nl;
  float shade = 0.56 + 0.44 * nl + 0.14 * nl2 * nl2 * nl2;
  shade *= 0.84 + 0.16 * smoothstep(0.0, 0.22, vUv.y);
  gl_FragColor = vec4(t.rgb * uLight * shade, 1.0);
  #include <fog_fragment>
}
