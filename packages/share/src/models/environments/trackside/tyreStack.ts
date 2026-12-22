import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'

export function tyreStackGeometry(compact = false): THREE.BufferGeometry {
  const k = new Kit(1.2)
  if (compact) {
    return k.cyl(0.365, 1, 8, { y: 0.5, colour: 0x242428 }).build()
  }
  for (let i = 0; i < 4; i++) {
    k.cyl(0.365, 0.155, 12, {
      y: 0.09 + i * 0.25,
      colour: i % 2 ? 0x2c2c2e : 0x232326,
    })
    k.cyl(0.315, 0.105, 12, { y: 0.215 + i * 0.25, colour: 0x18191c })
  }
  return k.build()
}

export function tyreWallMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.55,
  })
}

/** Tyre wall stack — four tyres laid flat and banded. */
export const tyreStack = propDefinition(models.tyreStack, {
  geometryKey: 'env/tyrestack',
  materialKey: 'env/tyrewall',
  build: tyreStackGeometry,
  surface: tyreWallMaterial,
})
