import * as T from 'three'
import { glow } from './glow'
import {
  sample,
  shaderMaterial,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const uniforms = {
    uColour: uniform(new T.Color(1.0, 0.42, 0.12)),
    uIntensity: uniform(1.0),
    uFogDensity: uniform(0),
  }
  const node = renderer !== 'glsl'
  let mat: T.Material
  if (node) {
    const { createGlowMaterial } = await import('./glow.tsl')
    const nMat = createGlowMaterial(uniforms)
    nMat.blending = T.AdditiveBlending
    nMat.side = T.DoubleSide
    mat = nMat
  } else {
    const sMat = shaderMaterial(glow)
    sMat.blending = T.AdditiveBlending
    sMat.uniforms = uniforms
    mat = sMat
  }
  const geo = new T.PlaneGeometry(2.6, 4.4, 1, 1).rotateX(-Math.PI / 2)
  const root = new T.Group()
  root.add(new T.Mesh(geo, mat))
  return {
    ...sample(root, undefined, (t) => {
      uniforms.uIntensity.value = 0.65 + 0.35 * Math.sin(t * 2.8)
    }),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
