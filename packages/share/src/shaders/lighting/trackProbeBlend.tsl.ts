import type * as THREE from 'three'
import { NodeMaterial } from 'three/webgpu'
import {
  Fn,
  If,
  float,
  max,
  mix,
  positionLocal,
  reference,
  uv,
  varying,
  vec4,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface TrackProbeBlendUniforms {
  uProbeA: { value: THREE.Texture | null }
  uProbeB: { value: THREE.Texture | null }
  uMix: { value: number }
  uGain: { value: number }
}

/**
 * Fullscreen blend between two probe textures with a soft HDR shoulder.
 * Pass `fullscreen: false` to project the mesh normally (e.g. for preview).
 */
export function createTrackProbeBlendMaterial(
  uniforms: TrackProbeBlendUniforms,
  fullscreen = true,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'TrackProbeBlend'

  const vUv = varying(uv(), 'vUv')
  if (fullscreen) {
    material.vertexNode = vec4(positionLocal.xy, 0.0, 1.0)
  }

  const sampleA = textureUniform(uniforms.uProbeA, true)
  const sampleB = textureUniform(uniforms.uProbeB, true)
  const uMix = reference('value', 'float', uniforms.uMix)
  const uGain = reference('value', 'float', uniforms.uGain)

  material.fragmentNode = Fn(() => {
    const a = sampleA(vUv)
    const b = sampleB(vUv)
    const col = mix(a.rgb, b.rgb, uMix).mul(uGain).toVar()
    // Soft HDR shoulder prevents close white walls & floodlight halos from inflating diffuse IBL.
    const peak = max(col.r, max(col.g, col.b))
    If(peak.greaterThan(1.65), () => {
      const over = peak.sub(1.65)
      col.mulAssign(
        float(1.65).add(over.div(float(1.0).add(over.mul(0.38)))).div(peak),
      )
    })
    return vec4(col, 1.0)
  })()

  return material
}

export const trackProbeBlend = defineShader({
  ...shaders.trackProbeBlend,
  previewRenderers: tslRenderers,
  createMaterial: createTrackProbeBlendMaterial,
})

export default shaders.trackProbeBlend
