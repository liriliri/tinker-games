import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'
import { pitKitMaterial } from './share/materials'

/** Wheel gun — the pneumatic nut gun on its hose. */
export function wheelGunGeometry(): THREE.BufferGeometry {
  return new Kit(0.8)
    .box(0.16, 0.17, 0.42, { y: 0.1, colour: 0xcf4a1e })
    .cyl(0.045, 0.3, 8, {
      y: 0.1,
      z: 0.32,
      rx: Math.PI / 2,
      colour: 0x6e747a,
    })
    .box(0.09, 0.1, 0.1, { y: 0.05, z: -0.24, colour: 0x2a2d31 })
    .cyl(0.02, 1.1, 6, {
      y: 0.02,
      z: -0.8,
      rx: Math.PI / 2,
      colour: 0x1c1e21,
    })
    .build()
}

/** Wheel gun — the pneumatic nut gun on its hose. */
export const wheelGun = propDefinition(models.wheelGun, {
  geometryKey: 'env/wheelgun',
  materialKey: 'env/pitkit',
  build: wheelGunGeometry,
  surface: pitKitMaterial,
})
