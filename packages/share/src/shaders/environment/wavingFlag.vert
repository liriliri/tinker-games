attribute float aPhase;
attribute float aCell;
uniform float uTime;
uniform float uWidth;
varying vec2 vUv;
varying vec3 vNrm;
#include <fog_pars_vertex>
void main() {
  vUv = vec2((aCell + uv.x) * 0.25, uv.y);
  vec3 p = position;
  float w = uv.x;
  float th = uTime * 6.0 + aPhase * 6.2831 + w * 7.0;
  p.z += sin(th) * 0.3 * w * w;
  p.y += sin(uTime * 4.3 + aPhase * 3.1 + w * 5.0) * 0.1 * w;
  float dz = 0.3 * (cos(th) * 7.0 * w * w + sin(th) * 2.0 * w);
  vec3 nLocal = normalize(vec3(-dz, 0.0, uWidth));
  vNrm = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * nLocal);
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
