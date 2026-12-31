import type { MeshStandardNodeMaterial, Node } from 'three/webgpu'
import { float, materialColor, mix, texture, uv, vec2 } from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export function applyBreakTiling<T extends MeshStandardNodeMaterial>(
  mat: T,
  macro = 0.173,
  low = 0.041,
  strength = 0.45,
): T {
  const map = mat.map
  if (!map) return mat
  const mapUv = uv().mul(vec2(map.repeat.x, map.repeat.y))
  const macroC = texture(map, mapUv.mul(macro)).rgb
  const lowV = texture(map, mapUv.mul(low)).g
  const base = (mat.colorNode ?? materialColor) as Node<'vec3'>
  mat.colorNode = mix(base, macroC, strength).mul(
    float(0.8).add(lowV.mul(0.44)),
  )
  mat.needsUpdate = true
  return mat
}

export const breakTiling = defineShader({
  ...shaders.breakTiling,
  previewRenderers: tslRenderers,
  apply: applyBreakTiling,
})

export default shaders.breakTiling
