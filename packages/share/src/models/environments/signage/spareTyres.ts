import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { furnitureMaterial } from './share/materials'

/** Spare tyre stack — the race spare on a low stand. */
export function spareTyresGeometry(): THREE.BufferGeometry {
  const k = new Kit(1.2)
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 4; i++) {
      k.cyl(0.35, 0.24, 10, {
        x: (r - 1) * 0.78,
        y: 0.13 + i * 0.25,
        colour: i % 2 ? 0x2b2b2d : 0x232326,
      })
    }
  }
  return k.build()
}

/** Spare tyre stack — the race spare on a low stand. */
export const spareTyres = propDefinition(models.spareTyres, {
  geometryKey: 'env/sparetyres',
  materialKey: 'env/furniture',
  build: spareTyresGeometry,
  surface: furnitureMaterial,
})
