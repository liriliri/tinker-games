attribute vec2 aCell;
attribute vec3 aTint;
attribute float aPhase;
uniform float uTime;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_vertex>
void main() {
  /*__CROWD_UV__*/
  vTint = aTint;
  float t = uTime * 1.9 + aPhase * 6.2831;
  float jump = pow(max(sin(t), 0.0), 3.0);
  vec3 p = position;
  p.x += sin(uTime * 1.1 + aPhase * 12.0) * 0.04;
  vec4 world = instanceMatrix * vec4(p, 1.0);
  world.y += jump * 0.15;
  vec4 mvPosition = modelViewMatrix * world;
  vShade = 0.66 + 0.34 * uv.y;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
