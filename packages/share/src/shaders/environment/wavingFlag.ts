import { defineShader } from '../defineShader'
import shaders from './shaders'
/**
 * FLAGS ARE SHADED CLOTH, NOT A FLAT FILL. The ripple already displaces the
 * surface, so its analytic derivative gives a real normal for free: `dz/dw`
 * against the flag's own width, keyed in VIEW space (the environment has no
 * handle on the sun, and a world-space key is wrong at several times of day).
 */
const vertexShader = `
attribute float aPhase;
attribute float aCell;
uniform float uTime;
uniform float uWidth;
varying vec2 vUv;
varying vec3 vNrm;
#include <fog_pars_vertex>
void main() {
  vUv = vec2( ( aCell + uv.x ) * 0.25, uv.y );
  vec3 p = position;
  float w = uv.x;
  float th = uTime * 6.0 + aPhase * 6.2831 + w * 7.0;
  p.z += sin( th ) * 0.30 * w * w;
  p.y += sin( uTime * 4.3 + aPhase * 3.1 + w * 5.0 ) * 0.10 * w;
  float dz = 0.30 * ( cos( th ) * 7.0 * w * w + sin( th ) * 2.0 * w );
  vec3 nLocal = normalize( vec3( -dz, 0.0, uWidth ) );
  vNrm = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * nLocal );
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const fragmentShader = `
uniform sampler2D uMap;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vNrm;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( uMap, vUv );
  vec3 L = normalize( vec3( -0.42, 0.52, 0.74 ) );
  float nl = abs( dot( normalize( vNrm ), L ) );
  float shade = 0.56 + 0.44 * nl + 0.14 * pow( nl, 6.0 );
  shade *= 0.84 + 0.16 * smoothstep( 0.0, 0.22, vUv.y );
  gl_FragColor = vec4( t.rgb * uLight * shade, 1.0 );
  #include <fog_fragment>
}
`

export const wavingFlag = defineShader({
  ...shaders.wavingFlag,
  vertexShader,
  fragmentShader,
})
export default shaders.wavingFlag
