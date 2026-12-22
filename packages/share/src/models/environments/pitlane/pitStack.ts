import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { pitKitMaterial } from './share/materials'

export function pitStackGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.8)
  // Rounded slick shoulders catch the light, and the open bead exposes the bore.
  const profile = [
    [0.225, -0.105],
    [0.255, -0.12],
    [0.34, -0.065],
    [0.34, 0.065],
    [0.255, 0.12],
    [0.225, 0.105],
    [0.225, -0.105],
  ].map(([radius, height]) => new THREE.Vector2(radius, height))
  const tyre = new THREE.LatheGeometry(profile, 12)
  for (let i = 0; i < 5; i++) {
    k.add(tyre, { y: 0.13 + i * 0.25, colour: 0x242426 })
  }
  tyre.dispose()
  return k.build()
}

/** Pit stack — five wheels on a stack. */
export const pitStack = propDefinition(models.pitStack, {
  geometryKey: 'env/pitstack',
  materialKey: 'env/pitkit',
  build: pitStackGeometry,
  surface: pitKitMaterial,
})
