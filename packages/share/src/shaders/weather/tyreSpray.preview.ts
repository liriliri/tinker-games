import * as T from 'three'
import { makeRng } from '../../lib/textures/noise'
import { tyreSpray } from './tyreSpray'
import {
  createSoftNoiseTexture,
  sample,
  shaderMaterial,
  uniform,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const count = 96
  const rng = makeRng(404)
  const base = new T.PlaneGeometry(2, 2)
  const geo = new T.InstancedBufferGeometry()
  geo.index = base.index
  geo.setAttribute('position', base.attributes.position)
  base.dispose()
  const origins = new Float32Array(count * 4)
  const drifts = new Float32Array(count * 4)
  const shapes = new Float32Array(count * 4)
  const contacts = new Float32Array(count * 3)
  const life = 1.6
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -0.8 : 0.8
    origins.set([side, 0.12, -0.5, -(i / count) * life], i * 4)
    drifts.set(
      [(rng() - 0.5) * 0.45, 0.8 + rng() * 1.1, 3.2 + rng() * 1.4, life],
      i * 4,
    )
    shapes.set([0.45 + rng() * 0.45, 0.45 + rng() * 0.45, 0.8, rng()], i * 4)
    contacts.set([side, -0.5, i % 5 === 0 ? 1 : 0], i * 3)
  }
  geo.setAttribute('aOrigin', new T.InstancedBufferAttribute(origins, 4))
  geo.setAttribute('aDrift', new T.InstancedBufferAttribute(drifts, 4))
  geo.setAttribute('aShape', new T.InstancedBufferAttribute(shapes, 4))
  geo.setAttribute('aContact', new T.InstancedBufferAttribute(contacts, 3))
  geo.instanceCount = count
  const film = createSoftNoiseTexture(128, 17)
  const uniforms = {
    uTime: uniform(0),
    uFilm: uniform(film),
  }
  const node = renderer !== 'glsl'
  let mat: T.Material
  if (node) {
    const { createTyreSprayMaterial } = await import('./tyreSpray.tsl')
    const nMat = createTyreSprayMaterial(uniforms)
    nMat.side = T.DoubleSide
    mat = nMat
  } else {
    const sMat = shaderMaterial(tyreSpray)
    sMat.uniforms = uniforms
    mat = sMat
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.frustumCulled = false
  const root = new T.Group()
  root.add(mesh)
  return {
    ...sample(
      root,
      () => film.dispose(),
      (t) => {
        const now = t % life
        for (let i = 0; i < count; i++) {
          const birth = -((i / count) * life)
          origins[i * 4 + 3] = now - ((now - birth + life) % life)
        }
        geo.attributes.aOrigin.needsUpdate = true
        uniforms.uTime.value = now
      },
    ),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
