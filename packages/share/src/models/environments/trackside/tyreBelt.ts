import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function tyreBeltGeometry(): THREE.BufferGeometry {
  return new Kit(0.5)
    .box(0.84, 1.1, 0.06, { y: 0.56, z: -0.4, colour: 0xf2f3f0 })
    .build()
}

export function tyreBeltMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.7,
    metalness: 0.0,
    envMapIntensity: 0.8,
  })
}

/** Tyre wall belt — the painted band that runs across the tyre stacks. */
export const tyreBelt = propDefinition(models.tyreBelt, {
  geometryKey: 'env/tyrebelt',
  materialKey: 'env/tyrebeltMat',
  build: tyreBeltGeometry,
  surface: tyreBeltMaterial,
})
