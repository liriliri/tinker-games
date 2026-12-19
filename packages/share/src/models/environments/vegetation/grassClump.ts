import * as THREE from 'three'
import { mergeGeometries } from '../../../lib/three/geometry'
import { grassBlade } from '../../../textures/terrain/grassBlade'
import { assets } from '../../share/assets'
import models from './models'
import { propDefinition } from '../../share/definition'
export function grassClumpGeometry() {
  const a = new THREE.PlaneGeometry(0.58, 0.42)
  a.translate(0, 0.21, 0)
  const b = a.clone()
  b.rotateY(Math.PI / 2)
  return mergeGeometries([a, b])
}
export const grassClump = propDefinition(models.grassClump, {
  geometryKey: 'model/grassClump',
  materialKey: 'model/grassClump',
  build: () => grassClumpGeometry(),
  surface: () =>
    new THREE.MeshStandardMaterial({
      map: assets.texture('model/grassBlade', () => grassBlade.create()),
      side: THREE.DoubleSide,
      alphaTest: 0.42,
    }),
})
