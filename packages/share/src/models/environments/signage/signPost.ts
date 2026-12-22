import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

/** Trackside signpost — a post with a sponsor panel. */
export function signPostGeometry(): THREE.BufferGeometry {
  return new Kit(0.6)
    .box(0.1, 2.5, 0.1, { x: -0.55, y: 1.25, colour: 0x8d9298 })
    .box(0.1, 2.5, 0.1, { x: 0.55, y: 1.25, colour: 0x8d9298 })
    .box(0.3, 0.14, 0.3, { x: -0.55, y: 0.07, colour: 0x7d8288 })
    .box(0.3, 0.14, 0.3, { x: 0.55, y: 0.07, colour: 0x7d8288 })
    .build()
}

export function signPostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x5f656b,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.7,
    envMapIntensity: 0.5,
  })
}

/** Trackside signpost — a post with a sponsor panel. */
export const signPost = propDefinition(models.signPost, {
  geometryKey: 'env/signpost',
  materialKey: 'env/signpost',
  build: signPostGeometry,
  surface: signPostMaterial,
})
