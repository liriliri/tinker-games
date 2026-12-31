import * as T from 'three'
import { makeRng } from '../../lib/textures/noise'
import {
  sample,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview(_ctx?: ShaderPreviewContext) {
  const sites = 180
  const parts = 5
  const rng = makeRng(21983)
  const pos = new Float32Array(sites * parts * 3)
  for (let i = 0; i < sites; i++) {
    const u = rng()
    const v = rng()
    const theta = u * Math.PI * 2
    const phi = Math.acos(0.1 + 0.9 * v)
    const x = Math.sin(phi) * Math.cos(theta)
    const y = Math.cos(phi)
    const z = Math.sin(phi) * Math.sin(theta)
    for (let p = 0; p < parts; p++) {
      pos.set([x, y, z], (i * parts + p) * 3)
    }
  }
  const uniforms = {
    time: uniform(0),
    speed: uniform(16),
    height: uniform(720),
  }
  const { MeshStandardNodeMaterial } = await import('three/webgpu')
  const { createBodySplashesMaterial } = await import('./bodySplashes.tsl')
  const base = new T.PlaneGeometry(1, 1)
  const geo = new T.InstancedBufferGeometry()
  geo.index = base.index
  geo.setAttribute('position', base.attributes.position)
  geo.setAttribute('uv', base.attributes.uv)
  base.dispose()
  geo.setAttribute('aOrigin', new T.InstancedBufferAttribute(pos, 3))
  geo.instanceCount = sites * parts
  const mat = createBodySplashesMaterial(uniforms, parts)
  const splashes = new T.Mesh(geo, mat)
  splashes.frustumCulled = false
  const bodyMat = new MeshStandardNodeMaterial({
    color: 0x242830,
    roughness: 0.35,
    metalness: 0.4,
  })
  const body = new T.Mesh(new T.SphereGeometry(0.98, 48, 32), bodyMat)
  const root = new T.Group()
  root.add(body, splashes)
  return {
    ...sample(root, undefined, (t) => {
      uniforms.time.value = t
    }),
    needs: 'node' as const,
  }
}
