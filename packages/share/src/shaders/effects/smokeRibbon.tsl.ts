import type * as THREE from 'three'
import { NodeMaterial } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  attribute,
  clamp,
  exp,
  float,
  fract,
  mix,
  modelViewMatrix,
  positionLocal,
  reference,
  sin,
  smoothstep,
  uv,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface SmokeRibbonUniforms {
  uMap: { value: THREE.Texture | null }
  uTime: { value: number }
  uColour: { value: THREE.Color }
  uFogColour: { value: THREE.Color }
  uFogDensity: { value: number }
}

export function createSmokeRibbonMaterial(
  uniforms: SmokeRibbonUniforms,
): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'SmokeRibbon'
  material.transparent = true
  material.depthWrite = false
  material.toneMapped = false

  const info = attribute<'vec2'>('aInfo', 'vec2')
  const vUv = varying(uv(), 'vUv')
  const vAge = varying(info.x, 'vAge')
  const vIntensity = varying(info.y, 'vIntensity')
  const mv = modelViewMatrix.mul(vec4(positionLocal, 1.0))
  const vViewZ = varying(mv.z.negate(), 'vViewZ')

  const sampleMap = textureUniform(uniforms.uMap, true)
  const uTime = reference('value', 'float', uniforms.uTime)
  const uColour = reference('value', 'color', uniforms.uColour)
  const uFogColour = reference('value', 'color', uniforms.uFogColour)
  const uFogDensity = reference('value', 'float', uniforms.uFogDensity)

  material.fragmentNode = Fn(() => {
    If(vIntensity.lessThanEqual(0.004).or(vAge.greaterThanEqual(1.0)), () => {
      Discard()
    })

    // Soft ribbon edge across width (0..1).
    const s = sin(clamp(vUv.y, 0.0, 1.0).mul(Math.PI))
    const edge = s.mul(s)

    const nUv = vec2(vUv.x.mul(0.5).add(uTime.mul(0.08)), vUv.y.mul(0.5))
    const nUv2 = vec2(
      vUv.x.mul(0.27).sub(uTime.mul(0.04)).add(0.5),
      vUv.y.mul(0.5).add(0.5),
    )
    const n1 = sampleMap(fract(nUv)).g
    const n2 = sampleMap(fract(nUv2)).b
    const noise = mix(n1, n2, 0.45)

    const late = smoothstep(0.2, 1.0, vAge)
    const erode = mix(
      1.0,
      smoothstep(late.mul(0.62), late.mul(0.62).add(0.36), noise.add(edge.mul(0.38))),
      late,
    )
    const endFade = smoothstep(0.0, 0.08, vUv.x).mul(
      float(1.0).sub(smoothstep(0.88, 1.0, vUv.x)),
    )
    const lifeFade = float(1.0)
      .sub(smoothstep(0.25, 1.0, vAge))
      .mul(smoothstep(0.0, 0.09, vAge))
    const alpha = edge
      .mul(endFade)
      .mul(erode)
      .mul(lifeFade)
      .mul(vIntensity)
      .mul(0.72)

    If(alpha.lessThan(0.004), () => {
      Discard()
    })

    const fogF = float(1.0).sub(
      exp(vViewZ.mul(vViewZ).mul(uFogDensity).mul(uFogDensity).negate()),
    )
    const col = mix(uColour, uFogColour, fogF.mul(0.88))
    return vec4(col, alpha)
  })()

  return material
}

export const smokeRibbon = defineShader({
  ...shaders.smokeRibbon,
  previewRenderers: tslRenderers,
  createMaterial: createSmokeRibbonMaterial,
})

export default shaders.smokeRibbon
