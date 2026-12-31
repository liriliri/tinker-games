import * as T from 'three'
import { smokeRibbon } from './smokeRibbon'
import {
  createSoftNoiseTexture,
  sample,
  shaderMaterial,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const segs = 32
  const positions = new Float32Array((segs + 1) * 2 * 3)
  const uvs = new Float32Array((segs + 1) * 2 * 2)
  const info = new Float32Array((segs + 1) * 2 * 2)
  const indices: number[] = []
  for (let i = 0; i <= segs; i++) {
    const f = i / segs
    const z = (f - 0.5) * 6
    const x = Math.sin(f * Math.PI * 1.5) * 0.75
    const halfW = 0.25 + f * 0.65
    positions.set(
      [x - halfW, 0.2 + f * 0.35, z, x + halfW, 0.2 + f * 0.35, z],
      i * 6,
    )
    uvs.set([f, 0, f, 1], i * 4)
    info.set([f, 1 - f * 0.6, f, 1 - f * 0.6], i * 4)
    if (i < segs) {
      const v = i * 2
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new T.BufferAttribute(uvs, 2))
  geo.setAttribute('aInfo', new T.BufferAttribute(info, 2))
  geo.setIndex(indices)
  const map = createSoftNoiseTexture(64, 11)
  const uniforms = {
    uMap: uniform(map),
    uColour: uniform(new T.Color(0.86, 0.88, 0.92)),
    uOpacity: uniform(0.85),
    uTime: uniform(0),
    uSunDir: uniform(new T.Vector3(0.4, 0.8, 0.4).normalize()),
    uSunColour: uniform(new T.Color(1.0, 0.96, 0.9)),
    uAmbColour: uniform(new T.Color(0.45, 0.52, 0.64)),
    uFogColour: uniform(new T.Color(0.6, 0.66, 0.74)),
    uFogDensity: uniform(0.0),
  }
  const node = renderer !== 'glsl'
  let mat: T.Material
  if (node) {
    const { createSmokeRibbonMaterial } = await import('./smokeRibbon.tsl')
    const nMat = createSmokeRibbonMaterial(uniforms)
    nMat.side = T.DoubleSide
    mat = nMat
  } else {
    const sMat = shaderMaterial(smokeRibbon)
    sMat.uniforms = uniforms
    mat = sMat
  }
  const root = new T.Group()
  root.add(new T.Mesh(geo, mat))
  return {
    ...sample(
      root,
      () => map.dispose(),
      (t) => {
        uniforms.uTime.value = t
      },
    ),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
