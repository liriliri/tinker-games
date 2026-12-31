import * as T from 'three'
import { makeRng } from '../../lib/textures/noise'
import { bodySplashes } from './bodySplashes'
import { sample, shaderMaterial, uniform } from '../../preview/shaderHelpers'

export default function preview() {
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
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  const mat = shaderMaterial(bodySplashes)
  mat.defines = { PARTICLES: parts }
  mat.uniforms = {
    time: uniform(0),
    speed: uniform(16),
    height: uniform(720),
  }
  const body = new T.Mesh(
    new T.SphereGeometry(0.98, 48, 32),
    new T.MeshStandardMaterial({
      color: 0x242830,
      roughness: 0.35,
      metalness: 0.4,
    }),
  )
  const root = new T.Group()
  root.add(body, new T.Points(geo, mat))
  return sample(root, undefined, (t) => {
    mat.uniforms.time.value = t
  })
}
