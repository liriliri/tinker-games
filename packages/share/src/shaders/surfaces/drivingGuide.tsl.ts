import type { Node, NodeMaterial } from 'three/webgpu'
import {
  abs,
  clamp,
  float,
  fract,
  fwidth,
  smoothstep,
  uv,
  varying,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export function applyDrivingGuide(material: NodeMaterial): void {
  const vGuideUv = varying(uv(), 'vGuideUv')
  const chevron = vGuideUv.y.add(abs(vGuideUv.x.sub(0.5)).mul(0.65))
  const aa = clamp(fwidth(chevron), 0.001, 0.22)
  const band = abs(fract(chevron).sub(0.5))
  const mask = float(1.0).sub(
    smoothstep(float(0.11).sub(aa), float(0.11).add(aa), band),
  )
  material.opacityNode = material.opacityNode
    ? (material.opacityNode as Node<'float'>).mul(mask)
    : mask
  material.needsUpdate = true
}

export const drivingGuide = defineShader({
  ...shaders.drivingGuide,
  previewRenderers: tslRenderers,
  apply: applyDrivingGuide,
})

export default shaders.drivingGuide
