import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function grandstandScreenGeometry(): THREE.BufferGeometry {
  return new Kit(0.5)
    .box(13.4, 8.2, 0.7, { y: 4.1, colour: 0x22262b })
    .box(14.2, 0.5, 1.0, { y: 8.6, colour: 0x9ba1a7 })
    .box(14.2, 0.5, 1.0, { y: -0.2, colour: 0x9ba1a7 })
    .box(0.9, 6.4, 0.9, { x: -4.6, y: -3.2, z: 0.1, colour: 0x8d9298 })
    .box(0.9, 6.4, 0.9, { x: 4.6, y: -3.2, z: 0.1, colour: 0x8d9298 })
    .box(9.6, 0.5, 0.5, { y: -5.0, z: 0.1, colour: 0x8d9298 })
    .build()
}

export function grandstandScreenMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.1,
    envMapIntensity: 0.6,
  })
}

/** Grandstand big screen — the frame and legs that carry the video panel. */
export const grandstandScreen = propDefinition(models.grandstandScreen, {
  geometryKey: 'env/bigscreen',
  materialKey: 'env/bigscreenMat',
  build: grandstandScreenGeometry,
  surface: grandstandScreenMaterial,
})
