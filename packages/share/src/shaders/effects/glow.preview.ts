import * as T from 'three'
import { glow } from './glow'
import { sample, shaderMaterial, uniform } from '../../preview/shaderHelpers'

export default function preview() {
  const mat = shaderMaterial(glow)
  mat.blending = T.AdditiveBlending
  mat.uniforms = {
    uColour: uniform(new T.Color(1.0, 0.42, 0.12)),
    uIntensity: uniform(1.0),
    uFogDensity: uniform(0),
  }
  const geo = new T.PlaneGeometry(2.6, 4.4, 1, 1).rotateX(-Math.PI / 2)
  const root = new T.Group()
  root.add(new T.Mesh(geo, mat))
  return sample(root, undefined, (t) => {
    mat.uniforms.uIntensity.value = 0.65 + 0.35 * Math.sin(t * 2.8)
  })
}
