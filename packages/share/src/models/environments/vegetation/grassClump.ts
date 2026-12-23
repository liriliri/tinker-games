import * as THREE from 'three'
import { grassBlade } from '../../../textures/terrain/grassBlade'
import { assets } from '../../../lib/models/assets'
import models from './models'
import { defineProp } from '../../defineModel'
import { crossedCardGeometry } from './share/geometry'

export function grassClumpGeometry() {
  return crossedCardGeometry(0.58, 0.42)
}

export const grassClump = defineProp(models.grassClump, {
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
