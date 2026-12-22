import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { towerMaterial } from './share/materials'

/** Camera pylon — a tall open lattice mast carrying a camera. */
export function pylonGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.4)
  const H = 36
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    k.box(0.28, H, 0.28, { x: dx * 0.95, y: H / 2, z: dz * 0.95 })
  }
  for (let i = 1; i * 3 < H; i++) {
    const y = i * 3
    k.box(2.1, 0.13, 0.13, { y, z: -0.95 })
    k.box(2.1, 0.13, 0.13, { y, z: 0.95 })
    k.box(0.13, 0.13, 2.1, { y, x: -0.95 })
    k.box(0.12, 3.5, 0.12, {
      y: y + 1.5,
      z: -0.95,
      rz: 0.5 * (i % 2 ? 1 : -1),
    })
    k.box(0.12, 3.5, 0.12, {
      y: y + 1.5,
      z: 0.95,
      rz: 0.5 * (i % 2 ? -1 : 1),
    })
  }
  k.box(8.0, 0.5, 1.5, { y: H + 0.5, colour: 0x9aa0a6 })
  for (let i = -3; i <= 3; i++) {
    k.box(0.95, 0.95, 0.36, {
      x: i * 1.05,
      y: H + 1.4,
      z: 0.45,
      rx: 0.45,
      colour: 0xf8f9f4,
    })
  }
  return k.build()
}

/** Camera pylon — a tall open lattice mast carrying a camera. */
export const pylon = propDefinition(models.pylon, {
  geometryKey: 'env/pylon',
  materialKey: 'env/towerMat',
  build: pylonGeometry,
  surface: towerMaterial,
})
