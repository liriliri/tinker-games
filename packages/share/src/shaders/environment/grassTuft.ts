import { defineShader } from '../defineShader'
import shaders from './shaders'
/**
 * Instanced grass cards. The card SHRINKS with view distance instead of fading:
 * an alpha ramp on a discard-based material either pops or needs sorting.
 * `uFade = (start, end)` in metres.
 */
const vertexShader = `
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
  vUv = vec2( mix( aWin.x, aWin.y, uv.x ), uv.y );
  vec4 root = instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
  float dist = -( modelViewMatrix * root ).z;
  float keep = 1.0 - smoothstep( uFade.x, uFade.y, dist );
  vec3 p = position;
  float bend = uv.y * uv.y;
  float w = sin( uTime * 1.7 + aPhase * 6.2831 ) * 0.5 + sin( uTime * 3.3 + aPhase * 11.0 ) * 0.2;
  p.x += w * 0.16 * bend;
  p.z += w * 0.10 * bend;
  p *= keep;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
  vShade = 0.74 + 0.30 * uv.y;
  vTint = aTint;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const fragmentShader = `
uniform sampler2D uMap;
uniform vec3 uLight;
uniform vec3 uTurf;
uniform vec3 uTurfDry;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( uMap, vUv );
  if ( t.a < 0.42 ) discard;
  float bl = dot( t.rgb, vec3( 0.32, 0.55, 0.13 ) ) / 0.115;
  vec3 turf = mix( uTurf, uTurfDry, clamp( ( bl - 0.90 ) * 1.1, 0.0, 1.0 ) );
  gl_FragColor = vec4( turf * clamp( bl, 0.58, 1.20 ) * vTint * uLight * vShade, 1.0 );
  #include <fog_fragment>
}
`

export const grassTuft = defineShader({
  ...shaders.grassTuft,
  vertexShader,
  fragmentShader,
})
export default shaders.grassTuft
