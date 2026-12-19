import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'
import { pitKitMaterial } from './share/materials'

/** Pit stack — five wheels on a stack. */
export function pitStackGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.8)
  for (let i = 0; i < 5; i++)
    k.cyl(0.34, 0.24, 10, { y: 0.13 + i * 0.25, colour: 0x1e1e20 })
  return k.build()
}

/** Pit stack — five wheels on a stack. */
export const pitStack = propDefinition(models.pitStack, {
  geometryKey: 'env/pitstack',
  materialKey: 'env/pitkit',
  build: pitStackGeometry,
  surface: pitKitMaterial,
})
