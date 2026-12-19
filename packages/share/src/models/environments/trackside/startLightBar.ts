import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'

export function startLightBarGeometry(): THREE.BufferGeometry {
  return new Kit(0.5)
    .box(9.6, 1.8, 0.36, { colour: 0x0a0b0d })
    .box(10.0, 0.16, 0.5, { y: 0.98, colour: 0x2a2d31 })
    .box(10.0, 0.16, 0.5, { y: -0.98, colour: 0x2a2d31 })
    .build()
}

export function startLightBarMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.4,
    metalness: 0.2,
    envMapIntensity: 0.8,
  })
}

/** Start light bar — the housing the five red lights sit in. */
export const startLightBar = propDefinition(models.startLightBar, {
  geometryKey: 'env/lightbar',
  materialKey: 'env/lightbarMat',
  build: startLightBarGeometry,
  surface: startLightBarMaterial,
})
