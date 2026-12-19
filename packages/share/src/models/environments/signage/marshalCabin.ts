import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'

import models from './models'
import { propDefinition } from '../../share/definition'
import { furnitureMaterial } from './share/materials'

/** Marshal cabin — the small building beside the flag post. */
export function marshalCabinGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.35)
  const W = 6.0,
    D = 2.9,
    H = 2.55
  k.box(W, H, D, { y: 1.28, colour: 0xdfe2e0 })
  for (let i = 0; i < 11; i++) {
    const x = -W / 2 + 0.3 + i * 0.54
    k.box(0.07, H - 0.14, 0.06, {
      x,
      y: 1.28,
      z: D / 2 + 0.02,
      colour: 0xc2c6c4,
    })
    k.box(0.07, H - 0.14, 0.06, {
      x,
      y: 1.28,
      z: -D / 2 - 0.02,
      colour: 0xb6bab8,
    })
  }
  for (const sx of [-1, 1]) {
    k.box(W / 2 + 0.14, 0.1, D + 0.34, {
      x: sx * (W / 4 + 0.06),
      y: 2.66,
      rz: sx * 0.16,
      colour: sx > 0 ? 0xc6cac8 : 0xb0b4b2,
    })
    for (let r = 0; r < 5; r++) {
      k.box(0.08, 0.08, D + 0.34, {
        x: sx * (0.28 + r * 0.55),
        y: 2.7 - (0.28 + r * 0.55) * 0.16,
        colour: sx > 0 ? 0xd2d6d4 : 0xa6aaa8,
      })
    }
  }
  k.box(0.22, 0.16, D + 0.4, { y: 2.76, colour: 0xdadedc })
  k.box(W + 0.26, 0.14, 0.12, {
    y: 2.52,
    z: D / 2 + 0.16,
    colour: 0x9ba19b,
  }) // fascia
  k.box(0.08, H, 0.08, {
    x: -W / 2 - 0.02,
    y: 1.28,
    z: D / 2 + 0.1,
    colour: 0x9ba19b,
  }) // downpipe
  k.box(1.02, 2.05, 0.07, {
    x: -2.0,
    y: 1.03,
    z: D / 2 + 0.02,
    colour: 0xa8b0aa,
  })
  k.box(0.86, 1.92, 0.06, {
    x: -2.0,
    y: 1.0,
    z: D / 2 + 0.06,
    colour: 0x515b62,
  })
  k.box(0.1, 0.05, 0.05, {
    x: -1.66,
    y: 1.02,
    z: D / 2 + 0.12,
    colour: 0xc8ccca,
  })
  k.box(1.2, 0.1, 0.42, {
    x: -2.0,
    y: 0.2,
    z: D / 2 + 0.28,
    colour: 0x8f9391,
  })
  k.box(1.2, 0.1, 0.42, {
    x: -2.0,
    y: 0.36,
    z: D / 2 + 0.14,
    colour: 0x9a9e9c,
  })
  k.box(2.68, 1.02, 0.06, {
    x: 1.2,
    y: 1.65,
    z: D / 2 - 0.03,
    colour: 0x39454c,
  })
  k.box(2.74, 0.07, 0.11, {
    x: 1.2,
    y: 1.16,
    z: D / 2 + 0.04,
    colour: 0xb0b6b2,
  })
  k.box(2.74, 0.07, 0.11, {
    x: 1.2,
    y: 2.14,
    z: D / 2 + 0.04,
    colour: 0xb0b6b2,
  })
  k.box(0.07, 1.02, 0.11, {
    x: -0.16,
    y: 1.65,
    z: D / 2 + 0.04,
    colour: 0xb0b6b2,
  })
  k.box(0.07, 1.02, 0.11, {
    x: 2.56,
    y: 1.65,
    z: D / 2 + 0.04,
    colour: 0xb0b6b2,
  })
  k.box(0.05, 1.02, 0.09, {
    x: 1.2,
    y: 1.65,
    z: D / 2 + 0.03,
    colour: 0xa8aeaa,
  })
  k.box(1.55, 0.36, 0.05, {
    x: -1.9,
    y: 2.28,
    z: D / 2 + 0.06,
    colour: 0xe8a41c,
  })
  k.box(0.42, 0.52, 0.2, {
    x: 2.62,
    y: 0.9,
    z: D / 2 + 0.1,
    colour: 0x6f7472,
  })
  k.box(W, 0.16, D, { y: 0.1, colour: 0x8f9391 })
  k.box(0.3, 0.32, 0.3, { x: -2.4, y: 0.16, z: 1.2, colour: 0x6f7472 })
  k.box(0.3, 0.32, 0.3, { x: 2.4, y: 0.16, z: 1.2, colour: 0x6f7472 })
  k.box(0.3, 0.32, 0.3, { x: -2.4, y: 0.16, z: -1.2, colour: 0x6f7472 })
  k.box(0.3, 0.32, 0.3, { x: 2.4, y: 0.16, z: -1.2, colour: 0x6f7472 })
  return k.build()
}

/** Marshal cabin — the small building beside the flag post. */
export const marshalCabin = propDefinition(models.marshalCabin, {
  geometryKey: 'env/cabin',
  materialKey: 'env/furniture',
  build: marshalCabinGeometry,
  surface: furnitureMaterial,
})
