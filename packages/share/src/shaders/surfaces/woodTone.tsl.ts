import type { MeshStandardNodeMaterial, Node } from 'three/webgpu'
import { dot, materialColor, mix, vec3 } from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface WoodToneOptions {
  /** How much of the flat luminance stays in the albedo. */
  saturation?: number
  /** Colour balance applied after the desaturation. */
  balance?: [number, number, number]
  key?: string
}

export function applyWoodTone<T extends MeshStandardNodeMaterial>(
  material: T,
  options: WoodToneOptions = {},
): T {
  const saturation = options.saturation ?? 0.72
  const balance = options.balance ?? [0.96, 1.0, 1.03]
  const base = (material.colorNode ?? materialColor) as Node<'vec3'>
  const luma = dot(base, vec3(0.2126, 0.7152, 0.0722))
  material.colorNode = mix(vec3(luma), base, saturation).mul(
    vec3(balance[0], balance[1], balance[2]),
  )
  material.needsUpdate = true
  return material
}

export const woodTone = defineShader({
  ...shaders.woodTone,
  previewRenderers: tslRenderers,
  apply: applyWoodTone,
})

export default shaders.woodTone
