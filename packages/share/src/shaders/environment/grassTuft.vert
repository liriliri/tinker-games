attribute vec3 aTint;
attribute float aPhase;
attribute vec2 aWin;
uniform float uTime;
uniform vec2 uFade;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_vertex>
void main() {
  vUv = vec2(mix(aWin.x, aWin.y, uv.x), uv.y);
  vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float dist = -(modelViewMatrix * root).z;
  float keep = 1.0 - smoothstep(uFade.x, uFade.y, dist);
  vec3 p = position;
  float bend = uv.y * uv.y;
  float w =
    sin(uTime * 1.7 + aPhase * 6.2831) * 0.5 +
    sin(uTime * 3.3 + aPhase * 11.0) * 0.2;
  p.x += w * 0.16 * bend;
  p.z += w * 0.1 * bend;
  p *= keep;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  vShade = 0.74 + 0.3 * uv.y;
  vTint = aTint;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
