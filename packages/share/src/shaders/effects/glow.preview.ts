import * as T from 'three'
import {
  sample,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview(_ctx?: ShaderPreviewContext) {
  const uniforms = {
    uColour: uniform(new T.Color(1.0, 0.42, 0.12)),
    uIntensity: uniform(1.0),
    uFogDensity: uniform(0),
  }
  const { createGlowMaterial } = await import('./glow.tsl')
  const mat = createGlowMaterial(uniforms)
  mat.blending = T.AdditiveBlending
  mat.side = T.DoubleSide
  const geo = new T.PlaneGeometry(2.6, 4.4, 1, 1).rotateX(-Math.PI / 2)
  const root = new T.Group()
  root.add(new T.Mesh(geo, mat))
  return {
    ...sample(root, undefined, (t) => {
      uniforms.uIntensity.value = 0.65 + 0.35 * Math.sin(t * 2.8)
    }),
    needs: 'node' as const,
  }
}
