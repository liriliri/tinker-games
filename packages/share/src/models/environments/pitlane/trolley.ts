import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp } from '../../defineModel'
import { pitKitMaterial } from './share/materials'

export function trolleyGeometry(distant = false): THREE.BufferGeometry {
  const k = new Kit(0.8)
  const steel = 0xa6afb8
  const graphite = 0x353e48
  const rubber = 0x191e24
  const yellow = 0xf3b725
  const rz = Math.PI / 2

  // Recessed drawer bank and narrow service locker.
  k.box(1.52, 0.61, 0.66, { y: 0.525, colour: graphite })
  k.box(1.48, 0.05, 0.64, { y: 0.2, colour: rubber })
  for (let i = 0; i < 4; i++) {
    const y = 0.31 + i * 0.14
    k.box(1.02, 0.128, 0.04, { x: -0.21, y, z: 0.346, colour: 0xc9ced3 })
    k.box(0.84, 0.033, 0.035, {
      x: -0.25,
      y: y + 0.03,
      z: 0.38,
      colour: graphite,
    })
    k.box(0.055, 0.032, 0.012, {
      x: 0.23,
      y: y + 0.03,
      z: 0.37,
      colour: yellow,
    })
  }
  k.box(0.41, 0.548, 0.04, { x: 0.525, y: 0.52, z: 0.346, colour: steel })
  k.box(0.036, 0.18, 0.04, { x: 0.38, y: 0.62, z: 0.38, colour: rubber })
  k.box(1.48, 0.54, 0.03, { y: 0.52, z: -0.34, colour: steel })
  k.box(1.5, 0.08, 0.04, { y: 0.72, z: -0.35, colour: yellow })
  k.box(1.56, 0.09, 0.72, { y: 0.87, colour: steel })
  k.box(1.46, 0.04, 0.6, { y: 0.93, colour: graphite })

  for (const side of [-1, 1]) {
    k.box(0.03, 0.51, 0.56, { x: side * 0.77, y: 0.52, colour: steel })
    if (!distant)
      for (let i = 0; i < 5; i++)
        k.box(0.02, 0.018, 0.32, {
          x: side * 0.786,
          y: 0.54 + i * 0.04,
          colour: graphite,
        })
    k.box(0.05, 0.4, 0.05, {
      x: side * 0.69,
      y: 1.1,
      z: -0.32,
      colour: steel,
    })
    if (!distant)
      k.cyl(0.038, 0.3, 12, {
        x: side * 0.48,
        y: 1.31,
        z: -0.32,
        rz,
        colour: rubber,
      })
    for (const end of [-1, 1]) {
      const x = side * 0.62
      const z = end * 0.23
      k.box(0.14, 0.045, 0.14, { x, y: 0.17, z, colour: steel })
      k.box(0.022, 0.095, 0.076, {
        x: x + side * 0.048,
        y: 0.12,
        z,
        colour: steel,
      })
      k.cyl(0.085, 0.074, distant ? 6 : 12, {
        x,
        y: 0.085,
        z,
        rz,
        colour: rubber,
      })
      if (!distant)
        k.cyl(0.038, 0.13, 10, { x, y: 0.085, z, rz, colour: graphite })
    }
  }
  k.cyl(0.027, 1.48, 12, { y: 1.31, z: -0.32, rz, colour: yellow })

  if (distant) return k.build()

  // Cordless impact wrench standing on its battery.
  k.box(0.19, 0.06, 0.14, { x: -0.43, y: 0.98, z: 0.04, colour: rubber })
  k.box(0.074, 0.19, 0.072, {
    x: -0.43,
    y: 1.09,
    z: 0.04,
    rz: -0.15,
    colour: graphite,
  })
  const axis = { y: 1.21, z: 0.04, rz }
  k.cyl(0.074, 0.2, 12, { ...axis, x: -0.41, colour: yellow })
  k.cyl(0.066, 0.04, 12, { ...axis, x: -0.52, colour: rubber })
  k.cyl(0.052, 0.09, 10, { ...axis, x: -0.27, colour: steel })
  k.cyl(0.034, 0.095, 8, { ...axis, x: -0.19, colour: rubber })

  // Graduated sockets on a retaining rail.
  k.box(0.55, 0.027, 0.13, { x: 0.32, y: 0.963, z: 0.13, colour: yellow })
  for (let i = 0; i < 5; i++) {
    const x = 0.12 + i * 0.1
    const r = 0.028 + i * 0.004
    k.cyl(r, 0.08, 10, { x, y: 1.015, z: 0.13, colour: steel })
    k.cyl(r * 0.68, 0.01, 6, { x, y: 1.054, z: 0.13, colour: rubber })
  }
  return k.build()
}

/** Pit trolley — the wheeled bench with a worktop. */
export const trolley = defineProp(models.trolley, {
  geometryKey: 'env/trolley',
  materialKey: 'env/pitkit',
  build: trolleyGeometry,
  surface: pitKitMaterial,
})
