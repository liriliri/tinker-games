import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
import type { MeshStandardMaterialParameters } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  float,
  mat2,
  reference,
  uv,
  normalMap,
  texture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

export function createSlabMaterial(parameters: MeshStandardMaterialParameters) {
  const material = new MeshStandardNodeMaterial(parameters)
  if (!material.map) return material

  material.map.updateMatrix()
  const sourceUV = reference('matrix', 'mat3', material.map).mul(
    vec3(uv(material.map.channel), 1),
  ).xy
  const panel = sourceUV.floor()
  const hash = panel.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract()
  const angle = hash.mul(4).floor().mul(1.5707963)
  const c = angle.cos()
  const s = angle.sin()
  const rotation = mat2(c, s.negate(), s, c)
  const flip = vec2(
    hash.mul(7.13).fract().greaterThan(0.5).select(float(-1), float(1)),
    1,
  )
  // Apply the map transform once, then rotate gradients with the panel.
  const mapUV = sourceUV
  const panelUV = panel.add(rotation.mul(mapUV.fract().sub(0.5)).mul(flip), 0.5)
  const dx = rotation.mul(mapUV.dFdx()).mul(flip)
  const dy = rotation.mul(mapUV.dFdy()).mul(flip)
  const diffuse = texture(material.map, panelUV).grad(dx, dy)
  const tint = hash
    .mul(3.71)
    .fract()
    .mix(vec3(0.97, 0.98, 1), vec3(1.06, 1.03, 0.98))
  material.colorNode = vec4(
    diffuse.rgb.mul(
      reference('color', 'color', material).rgb,
      tint,
      hash.mul(5.91).fract().mul(0.12).add(0.96),
    ),
    diffuse.a,
  )
  if (material.roughnessMap) {
    material.roughnessNode = texture(material.roughnessMap, panelUV)
      .grad(dx, dy)
      .g.mul(material.roughness)
  }
  if (material.normalMap) {
    material.normalNode = normalMap(
      texture(material.normalMap, panelUV).grad(dx, dy),
      vec2(material.normalScale),
    )
  }
  return material
}

export const slab = defineShader({
  ...shaders.slab,
  previewRenderers: tslRenderers,
  createMaterial: createSlabMaterial,
})
