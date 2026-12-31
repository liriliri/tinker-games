import { AdditiveBlending, type Color } from 'three'
import { NodeMaterial } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
  abs,
  clamp,
  exp,
  float,
  mix,
  modelViewMatrix,
  positionLocal,
  pow,
  reference,
  smoothstep,
  uv,
  varying,
  vec4,
} from 'three/tsl'
import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'

export interface GlowUniforms {
  uColour: { value: Color }
  uIntensity: { value: number }
  uFogDensity: { value: number }
}

export function createGlowMaterial(uniforms: GlowUniforms): NodeMaterial {
  const material = new NodeMaterial()
  material.name = 'Glow'
  material.transparent = true
  material.blending = AdditiveBlending
  material.depthWrite = false
  material.toneMapped = false

  const vUv = varying(uv(), 'vUv')
  const mv = modelViewMatrix.mul(vec4(positionLocal, 1.0))
  const vZ = varying(mv.z.negate(), 'vZ')

  const uColour = reference('value', 'color', uniforms.uColour)
  const uIntensity = reference('value', 'float', uniforms.uIntensity)
  const uFogDensity = reference('value', 'float', uniforms.uFogDensity)

  material.fragmentNode = Fn(() => {
    // v = 0 at the diffuser, 1 at the trail end; the peak must sit in the beam, since
    // v ~ 0.05 (0.26 m behind the diffuser) stays occluded under the floor.
    const v = vUv.y
    const halfW = mix(0.3, 1.0, pow(v, 0.55))
    const across = clamp(
      float(1.0).sub(abs(vUv.x.mul(2.0).sub(1.0)).div(halfW)),
      0.0,
      1.0,
    )
    const along = pow(float(1.0).sub(v), 1.5).mul(smoothstep(0.0, 0.17, v))
    const a = across.mul(across).mul(along).toVar()
    a.mulAssign(exp(vZ.mul(vZ).mul(uFogDensity).mul(uFogDensity).negate()))
    If(a.lessThan(0.002), () => {
      Discard()
    })
    // uIntensity peaks near 1.05; 0.42 over 0.03-0.06 linear tarmac gives ~0.21 red,
    // staying under the 1.25 bloom threshold.
    return vec4(uColour.mul(a.mul(uIntensity).mul(0.42)), 1.0)
  })()

  return material
}

export const glow = defineShader({
  ...shaders.glow,
  previewRenderers: tslRenderers,
  createMaterial: createGlowMaterial,
})

export default shaders.glow
