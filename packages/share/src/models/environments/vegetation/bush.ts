import * as THREE from 'three'
import { mergeGeometries } from '../../../lib/models/geometry'
import { treeMass } from '../../../textures/terrain/treeMass'
import { assets } from '../../../lib/models/assets'
import models from './models'
import { propDefinition } from '../../../lib/models/definition'
export function bushGeometry() {
  const a = new THREE.PlaneGeometry(5.4, 1.7)
  a.translate(0, 0.85, 0)
  const b = new THREE.PlaneGeometry(1.5, 1.5)
  b.translate(0, 0.75, 0)
  b.rotateY(Math.PI / 2)
  return mergeGeometries([a, b])
}
export const bush = propDefinition(models.bush, {
  geometryKey: 'model/bush',
  materialKey: 'model/bush',
  build: () => bushGeometry(),
  surface: () =>
    new THREE.MeshStandardMaterial({
      map: assets.texture('model/treeMass', () => treeMass.create()),
      side: THREE.DoubleSide,
      alphaTest: 0.42,
    }),
})
