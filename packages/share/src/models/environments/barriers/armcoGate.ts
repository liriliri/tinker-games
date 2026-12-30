import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp, type PropSpec } from '../../defineModel'
import { armcoPostMaterial } from './armcoPost'

export const ARMCO_GATE_HEIGHT = 1.62

export function armcoGateGeometry(
  detail: 'high' | 'low' = 'high',
): THREE.BufferGeometry {
  if (detail === 'low') {
    return new Kit(0.8)
      .box(0.19, ARMCO_GATE_HEIGHT, 0.11, {
        y: ARMCO_GATE_HEIGHT / 2,
        colour: 0x767c82,
      })
      .box(0.205, 0.17, 0.145, { y: 1.34, colour: 0xd8b02a })
      .build()
  }
  return (
    new Kit(0.8)
      .box(0.19, ARMCO_GATE_HEIGHT, 0.11, {
        y: ARMCO_GATE_HEIGHT / 2,
        colour: 0x767c82,
      })
      .box(0.075, 1.54, 0.11, { y: 0.79, z: -0.095, colour: 0x5a6066 })
      .box(0.15, 0.26, 0.13, { y: 0.74, z: 0.09, colour: 0x9299a0 })
      .box(0.205, 0.17, 0.145, { y: 1.34, colour: 0xd8b02a })
      // The black cap overlaps the yellow collar, so its sides need clearance.
      .box(0.211, 0.085, 0.15, { y: 1.42, colour: 0x24262a })
      .build()
  )
}

export const armcoGateSpec = {
  geometryKey: 'env/railgate',
  materialKey: 'env/railpost',
  build: () => armcoGateGeometry(),
  surface: armcoPostMaterial,
} satisfies PropSpec

/** Armco gate post — the taller post that carries the marshal opening marker. */
export const armcoGate = defineProp(models.armcoGate, armcoGateSpec)
