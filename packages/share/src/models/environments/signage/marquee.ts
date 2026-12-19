import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'
import { furnitureMaterial } from './share/materials'

/** Sponsor marquee — the arched board over the circuit. */
export function marqueeGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.3)
  const W = 12,
    D = 8,
    H = 2.6,
    RIDGE = 1.7
  const pitch = Math.atan2(RIDGE, D / 2)
  const slope = Math.hypot(RIDGE, D / 2)
  k.box(W, 0.1, slope, {
    y: H + RIDGE / 2,
    z: -D / 4,
    rx: pitch,
    colour: 0xf2f0ea,
  })
  k.box(W, 0.1, slope, {
    y: H + RIDGE / 2,
    z: D / 4,
    rx: -pitch,
    colour: 0xf2f0ea,
  })
  for (const sx of [-1, 1]) {
    k.box(0.12, H, 0.12, {
      x: sx * (W / 2 - 0.2),
      y: H / 2,
      z: -D / 2 + 0.2,
      colour: 0xc8ccca,
    })
    k.box(0.12, H, 0.12, {
      x: sx * (W / 2 - 0.2),
      y: H / 2,
      z: D / 2 - 0.2,
      colour: 0xc8ccca,
    })
    k.box(0.12, H, 0.12, {
      x: sx * (W / 2 - 0.2),
      y: H / 2,
      z: 0,
      colour: 0xc8ccca,
    })
  }
  k.box(W, H * 0.9, 0.08, {
    y: H * 0.45,
    z: -D / 2 + 0.2,
    colour: 0xeceae4,
  })
  k.box(0.2, RIDGE, D, { y: H + RIDGE / 2, colour: 0xe6e4de })
  return k.build()
}

/** Sponsor marquee — the arched board over the circuit. */
export const marquee = propDefinition(models.marquee, {
  geometryKey: 'env/marquee',
  materialKey: 'env/furniture',
  build: marqueeGeometry,
  surface: furnitureMaterial,
})
