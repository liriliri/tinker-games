import type * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp } from '../../defineModel'
import { towerMaterial } from './share/materials'

export function pylonGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.4)
  const height = 36
  const bay = 3
  const halfWidth = 0.95
  const steel = 0xb4bbc1
  const brace = 0x929da7
  const housing = 0xcbd1d5
  const dark = 0x434c56

  // The braces run between the actual corner joints on all four faces.
  const diagonal = Math.hypot(2 * halfWidth, bay)
  const slope = Math.atan2(2 * halfWidth, bay)
  for (const x of [-halfWidth, halfWidth]) {
    for (const z of [-halfWidth, halfWidth]) {
      k.box(0.38, 0.075, 0.38, { x, y: 0.0375, z, colour: dark })
      k.box(0.28, height, 0.28, { x, y: height / 2, z, colour: steel })
    }
  }
  for (let y = 0; y <= height; y += bay) {
    const direction = (y / bay) % 2 === 0 ? 1 : -1
    for (const side of [-1, 1]) {
      const offset = side * halfWidth
      const level = Math.max(0.07, y)
      k.box(2 * halfWidth, 0.14, 0.14, { y: level, z: offset, colour: steel })
      k.box(0.14, 0.14, 2 * halfWidth, { x: offset, y: level, colour: steel })
      if (y === height) continue
      k.box(0.11, diagonal, 0.11, {
        y: y + bay / 2,
        z: offset,
        rz: side * direction * slope,
        colour: brace,
      })
      k.box(0.11, diagonal, 0.11, {
        x: offset,
        y: y + bay / 2,
        rx: side * direction * slope,
        colour: brace,
      })
    }
  }

  // The cap bears on all four legs; a saddle joins it to the projecting equipment rail.
  k.box(2.32, 0.22, 2.32, { y: height + 0.09, colour: steel })
  k.box(2.12, 0.27, 1.34, { y: height + 0.29, colour: brace })
  k.box(8, 0.33, 1.18, { y: height + 0.55, colour: steel })
  const armAngle = Math.atan2(2.65, 1.72)
  for (const side of [-1, 1]) {
    k.box(0.22, 0.2, 2.08, {
      x: side * halfWidth,
      y: height - 1.3,
      colour: steel,
    })
    for (const z of [-0.43, 0.43]) {
      k.box(0.16, Math.hypot(2.65, 1.72), 0.16, {
        x: side * 2.3,
        y: height - 0.44,
        z,
        rz: -side * armAngle,
        colour: brace,
      })
    }
  }

  for (let i = -3; i <= 3; i++) {
    const x = i * 1.05
    const y = height + 1.21
    const z = 0.31
    const tilt = 0.34
    k.box(0.67, 0.085, 0.42, { x, y: height + 0.742, z, colour: dark })
    for (const side of [-1, 1]) {
      k.box(0.085, 0.52, 0.21, {
        x: x + side * 0.306,
        y: height + 0.975,
        z,
        colour: brace,
      })
    }
    k.box(0.58, 0.64, 0.5, { x, y, z, rx: tilt, colour: housing })
    k.box(0.56, 0.6, 0.08, {
      x,
      y: y - 0.255 * Math.sin(tilt),
      z: z + 0.255 * Math.cos(tilt),
      rx: tilt,
      colour: dark,
    })
    k.cyl(0.182, 0.075, 12, {
      x,
      y: y - 0.32 * Math.sin(tilt),
      z: z + 0.32 * Math.cos(tilt),
      rx: Math.PI / 2 + tilt,
      colour: 0x687c90,
    })
  }
  return k.build()
}

/** Camera pylon — a tall open lattice mast carrying a camera. */
export const pylon = defineProp(models.pylon, {
  geometryKey: 'env/pylon',
  materialKey: 'env/towerMat',
  build: pylonGeometry,
  surface: towerMaterial,
})
