uniform sampler2D uMap;
uniform vec3 uLight;
uniform vec3 uTurf;
uniform vec3 uTurfDry;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.42) discard;
  float bl = dot(t.rgb, vec3(0.32, 0.55, 0.13)) / 0.115;
  vec3 turf = mix(uTurf, uTurfDry, clamp((bl - 0.9) * 1.1, 0.0, 1.0));
  gl_FragColor = vec4(
    turf * clamp(bl, 0.58, 1.2) * vTint * uLight * vShade,
    1.0
  );
  #include <fog_fragment>
}
