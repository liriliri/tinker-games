import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function debrisFencePostGeometry(compact = false): THREE.BufferGeometry {
  const mast = new Kit(0.6)
    .box(0.09, 4.62, 0.075, { y: 2.31 }) // mast
    .box(0.075, 1.42, 0.065, { y: 5.28, z: -0.3, rx: -0.46 }) // cranked head
  if (compact) return mast.build()
  return mast
    .box(0.2, 0.06, 0.09, { y: 4.58, colour: 0xb4b8bc }) // head bracket
    .box(0.26, 0.16, 0.26, { y: 0.08, colour: 0x9a9d9f }) // base plate
    .box(0.055, 0.62, 0.055, { y: 1.44, z: 0.3, rx: 0.72 }) // rear stay
    .box(0.045, 0.045, 0.3, { y: 2.6, z: 0.14 }) // rail cleats
    .box(0.045, 0.045, 0.3, { y: 4.1, z: 0.14 })
    .build()
}

export function debrisFencePostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x5c6268,
    vertexColors: true,
    roughness: 0.66,
    metalness: 0.75,
    envMapIntensity: 0.55,
  })
}

/** Debris-fence line post — 90 mm galvanised RHS with a cranked head. */
export const debrisFencePost = propDefinition(models.debrisFencePost, {
  geometryKey: 'env/fencepost',
  materialKey: 'env/fencepost',
  build: debrisFencePostGeometry,
  surface: debrisFencePostMaterial,
})
