import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { pitKitMaterial } from './share/materials'

/** Pit trolley — the wheeled bench with a worktop. */
export function trolleyGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.8)
  k.box(1.52, 0.6, 0.66, { y: 0.52, colour: 0xc9ced3 })
  for (let d = 0; d < 4; d++)
    k.box(1.42, 0.025, 0.7, { y: 0.26 + d * 0.135, colour: 0x5c6268 })
  k.box(1.56, 0.09, 0.72, { y: 0.87, colour: 0x9aa0a6 }) // worktop
  k.box(1.3, 0.05, 0.54, { y: 0.925, colour: 0x3f454b }) // rubber mat
  k.box(1.44, 0.11, 0.1, { y: 0.795, z: -0.34, colour: 0xd8b23a }) // team band
  k.box(0.075, 0.46, 0.075, { x: -0.72, y: 1.1, colour: 0x8d9298 }) // handle stanchions
  k.box(0.075, 0.46, 0.075, { x: 0.72, y: 1.1, colour: 0x8d9298 })
  k.box(1.58, 0.065, 0.065, { y: 1.32, colour: 0xa8adb2 }) // handle bar
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      k.cyl(0.085, 0.055, 8, {
        x: sx * 0.6,
        y: 0.1,
        z: sz * 0.24,
        rz: Math.PI / 2,
        colour: 0x1c1e21,
      })
    }
  }
  return k.build()
}

/** Pit trolley — the wheeled bench with a worktop. */
export const trolley = propDefinition(models.trolley, {
  geometryKey: 'env/trolley',
  materialKey: 'env/pitkit',
  build: trolleyGeometry,
  surface: pitKitMaterial,
})
