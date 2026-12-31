import { composeShader } from '../../lib/shaders/composeShader'
import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import * as THREE from 'three'
import { CROWD_COLS, CROWD_ROWS } from '../../textures/sprites/crowd'
import vertexTemplate from './spectators.vert?raw'
import fragmentShader from './spectators.frag?raw'

const vertexShader = composeShader(vertexTemplate, {
  CROWD_UV: `vUv = aCell + uv * vec2(${(1 / CROWD_COLS).toFixed(6)}, ${(1 / CROWD_ROWS).toFixed(6)});`,
})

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
    userData: { spectators: true },
  })
}

export const spectators = defineShader({
  ...shaders.spectators,
  previewRenderers: glslAndTsl,
  vertexShader,
  fragmentShader,
})
export default shaders.spectators
