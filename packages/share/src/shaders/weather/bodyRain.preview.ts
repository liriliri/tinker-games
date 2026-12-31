import * as T from 'three'
import { bodyRain } from './bodyRain'
import { sample, type ShaderPreviewContext } from '../../preview/shaderHelpers'

export default function preview({ environment }: ShaderPreviewContext) {
  const flow = new T.Vector3(0.35, 0.85, 0)
  const mat = new T.MeshPhysicalMaterial({
    color: 0xb02a14,
    metalness: 0.45,
    roughness: 0.24,
    clearcoat: 1,
    envMap: environment(),
  })
  bodyRain.apply(mat, flow, false)
  const sphere = new T.Mesh(new T.SphereGeometry(1, 96, 64), mat)
  return sample(sphere, undefined, (t) => {
    flow.set(0.35, 0.85, t * 0.6)
  })
}
