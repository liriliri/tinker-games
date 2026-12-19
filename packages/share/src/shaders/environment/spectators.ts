import { defineShader } from '../defineShader'
import shaders from './shaders'
import * as THREE from 'three'
import { CROWD_COLS, CROWD_ROWS } from '../../textures/sprites/crowd'
const vertexShader = `
attribute vec2 aCell;
attribute vec3 aTint;
attribute float aPhase;
uniform float uTime;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_vertex>
void main() {
  vUv = aCell + uv * vec2( ${(1 / CROWD_COLS).toFixed(6)}, ${(1 / CROWD_ROWS).toFixed(6)} );
  vTint = aTint;
  float t = uTime * 1.9 + aPhase * 6.2831;
  float jump = pow( max( sin( t ), 0.0 ), 3.0 );
  vec3 p = position;
  p.x += sin( uTime * 1.1 + aPhase * 12.0 ) * 0.04;
  vec4 world = instanceMatrix * vec4( p, 1.0 );
  world.y += jump * 0.15;
  vec4 mvPosition = modelViewMatrix * world;
  vShade = 0.66 + 0.34 * uv.y;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const fragmentShader = `
uniform sampler2D uMap;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( uMap, vUv );
  float a = ( t.a - 0.5 ) / max( fwidth( t.a ), 1e-5 ) + 0.5;
  if ( a < 0.5 ) discard;
  vec3 c = t.rgb * mix( vec3( 1.0 ), vTint, 0.6 );
  gl_FragColor = vec4( c * uLight * vShade, 1.0 );
  #include <fog_fragment>
}
`

export function spriteMaterial(
  map: THREE.Texture,
  uTime: { value: number },
  light = 1.18,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({}, THREE.UniformsLib.fog, {
      uMap: { value: map },
      uLight: { value: new THREE.Color(light, light * 0.98, light * 0.94) },
      uTime,
    }),
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    fog: true,
  })
}

export const spectators = defineShader({
  ...shaders.spectators,
  vertexShader,
  fragmentShader,
})
export default shaders.spectators
