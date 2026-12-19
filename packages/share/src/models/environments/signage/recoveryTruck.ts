import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'
import { furnitureMaterial } from './share/materials'

/** Recovery truck — flatbed, cab and crane. */
export function recoveryTruckGeometry(): THREE.BufferGeometry {
  return new Kit(0.4)
    .box(2.5, 1.5, 5.6, { y: 1.35, z: 0.6, colour: 0xd8d2c4 }) // flatbed body
    .box(2.4, 1.6, 2.2, { y: 1.5, z: -3.2, colour: 0xd05a2a }) // cab
    .box(2.2, 0.7, 2.0, { y: 2.5, z: -3.1, colour: 0x37424c }) // cab glass
    .box(0.35, 0.45, 5.4, { x: -1.28, y: 0.62, z: 0.6, colour: 0x26292c })
    .box(0.35, 0.45, 5.4, { x: 1.28, y: 0.62, z: 0.6, colour: 0x26292c })
    .box(0.5, 0.5, 3.6, { y: 2.6, z: 1.2, ry: 0.0, colour: 0xb8b2a4 }) // crane boom
    .box(2.5, 0.22, 0.5, { y: 2.28, z: -2.0, colour: 0xf0c400 })
    .build()
}

/** Recovery truck — flatbed, cab and crane. */
export const recoveryTruck = propDefinition(models.recoveryTruck, {
  geometryKey: 'env/recovery',
  materialKey: 'env/furniture',
  build: recoveryTruckGeometry,
  surface: furnitureMaterial,
})
