import * as THREE from 'three'
import { mergeGeometries } from '../../../lib/models/geometry'
import { treeMass } from '../../../textures/terrain/treeMass'
import { assets } from '../../../lib/models/assets'
import models from './models'
import { propDefinition } from '../../../lib/models/definition'
export function hedgeGeometry() {
  const a = new THREE.PlaneGeometry(8.4, 2.5)
  a.translate(0, 1.25, 0)
  const b = new THREE.PlaneGeometry(2.3, 2.2)
  b.translate(0, 1.1, 0)
  b.rotateY(Math.PI / 2)
  return mergeGeometries([a, b])
}
export const hedge = propDefinition(models.hedge, {
  geometryKey: 'model/hedge',
  materialKey: 'model/hedge',
  build: () => hedgeGeometry(),
  surface: () =>
    new THREE.MeshStandardMaterial({
      map: assets.texture('model/treeMass', () => treeMass.create()),
      side: THREE.DoubleSide,
      alphaTest: 0.42,
    }),
})
