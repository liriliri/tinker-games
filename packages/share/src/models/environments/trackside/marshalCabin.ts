import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp } from '../../defineModel'
import { furnitureMaterial } from './share/materials'

interface CabinOptions {
  detail?: 'high' | 'low'
}

export function marshalCabinGeometry({
  detail = 'high',
}: CabinOptions = {}): THREE.BufferGeometry {
  const k = new Kit(0.35)
  const W = 6.0,
    D = 2.9,
    H = 2.55
  const floor = 0.18
  const halfDepth = D / 2
  const roofEdge = halfDepth + 0.24
  const roofRise = 0.44
  const eaves = H - (roofEdge - halfDepth) * (roofRise / halfDepth)
  const ridge = H + roofRise
  const roofLength = W + 0.38
  const flashing = 0x565e61

  k.box(W, H - floor, D, { y: (H + floor) / 2, colour: 0xdfe2e0 })
  k.box(0.86, 1.92, 0.1, {
    x: -2.0,
    y: floor + 0.96,
    z: D / 2 + 0.04,
    colour: 0x515b62,
  })
  k.box(1.2, floor, 0.3, {
    x: -2.0,
    y: floor / 2,
    z: halfDepth + 0.15,
    colour: 0x9a9e9c,
  })
  k.box(1.2, floor / 2, 0.29, {
    x: -2.0,
    y: floor / 4,
    z: halfDepth + 0.445,
    colour: 0x8f9391,
  })
  k.box(2.68, 1.02, 0.06, {
    x: 1.2,
    y: 1.65,
    z: D / 2 + 0.025,
    colour: 0x39454c,
  })
  k.box(1.55, 0.18, 0.1, {
    x: -1.9,
    y: 2.34,
    z: D / 2 + 0.04,
    colour: 0xe8a41c,
  })
  k.box(W, floor, D, { y: floor / 2, colour: 0x8f9391 })
  for (const side of [-1, 1]) {
    k.box(roofLength, 0.1, 0.1, {
      y: eaves + 0.01,
      z: side * (roofEdge + 0.045),
      colour: flashing,
    })
  }
  if (detail === 'high') {
    for (let i = 0; i < 11; i++) {
      const x = -W / 2 + 0.3 + i * 0.54
      if (x < -2.55 || (x > -1.45 && x < -0.22) || x > 2.62) {
        k.box(0.05, H - floor, 0.04, {
          x,
          y: (H + floor) / 2,
          z: halfDepth + 0.015,
          colour: 0xc2c6c4,
        })
      }
      k.box(0.05, H - floor, 0.04, {
        x,
        y: (H + floor) / 2,
        z: -halfDepth - 0.015,
        colour: 0xc2c6c4,
      })
    }

    k.box(0.06, eaves - floor, 0.06, {
      x: -W / 2 + 0.13,
      y: (eaves + floor) / 2,
      z: roofEdge + 0.045,
      colour: flashing,
    })
    k.box(1.02, 2.05, 0.07, {
      x: -2.0,
      y: floor + 1.025,
      z: D / 2 + 0.02,
      colour: 0xa8b0aa,
    })
    k.box(0.1, 0.05, 0.05, {
      x: -1.66,
      y: floor + 0.98,
      z: D / 2 + 0.12,
      colour: 0xc8ccca,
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
    k.box(0.07, 0.91, 0.11, {
      x: -0.16,
      y: 1.65,
      z: D / 2 + 0.04,
      colour: 0xb0b6b2,
    })
    k.box(0.07, 0.91, 0.11, {
      x: 2.56,
      y: 1.65,
      z: D / 2 + 0.04,
      colour: 0xb0b6b2,
    })
    k.box(0.05, 0.91, 0.13, {
      x: 1.2,
      y: 1.65,
      z: D / 2 + 0.03,
      colour: 0xa8aeaa,
    })
    k.box(0.42, 0.52, 0.2, {
      x: 2.62,
      y: 0.9,
      z: D / 2 + 0.1,
      colour: 0x6f7472,
    })

    const steel = 0x929ea5
    const dark = 0x354550
    const amber = 0xe8a41c
    // Entry glazing, weather hood and high-visibility step edges.
    k.box(0.66, 0.7, 0.045, { x: -2, y: 1.59, z: 1.55, colour: steel })
    k.box(0.58, 0.62, 0.03, { x: -2, y: 1.59, z: 1.58, colour: dark })
    k.box(1.58, 0.055, 0.55, { x: -1.95, y: 2.245, z: 1.718, colour: flashing })
    for (let i = 0; i < 2; i++) {
      k.box(1.14, 0.033, 0.028, {
        x: -2,
        y: 0.18 - i * 0.09,
        z: 1.736 + i * 0.29,
        colour: amber,
      })
    }

    // First-aid cabinet and cross between the door and the observation window.
    k.box(0.56, 0.62, 0.18, { x: -0.81, y: 1.45, z: 1.53, colour: 0x187853 })
    k.box(0.36, 0.11, 0.025, { x: -0.81, y: 1.45, z: 1.63, colour: 0xffffff })
    for (const side of [-1, 1]) {
      k.box(0.11, 0.125, 0.025, {
        x: -0.81,
        y: 1.45 + side * 0.1175,
        z: 1.63,
        colour: 0xffffff,
      })
      // End windows and a louvred grille below each sill.
      k.box(0.055, 1.12, 1.83, { x: side * 3.02, y: 1.65, colour: steel })
      k.box(0.04, 0.96, 1.68, { x: side * 3.06, y: 1.65, colour: dark })
      k.box(0.05, 1.0, 0.06, { x: side * 3.09, y: 1.65, colour: steel })
      k.box(0.045, 0.39, 0.92, { x: side * 3.015, y: 0.63, colour: dark })
      for (let i = 0; i < 4; i++)
        k.box(0.07, 0.04, 0.84, {
          x: side * 3.055,
          y: 0.51 + i * 0.08,
          colour: steel,
        })
    }
    k.box(2.94, 0.065, 0.42, { x: 1.2, y: 2.24, z: 1.65, colour: flashing })
    k.box(2.88, 0.08, 0.18, { x: 1.2, y: 1.11, z: 1.53, colour: steel })
    k.box(2.65, 0.045, 0.09, { x: 1.2, y: 1.89, z: 1.52, colour: steel })
    k.box(0.04, 0.58, 0.04, { x: 2.62, y: 0.39, z: 1.51, colour: flashing })
    for (let i = 0; i < 3; i++)
      k.box(0.27, 0.034, 0.04, {
        x: 2.62,
        y: 0.9 + i * 0.075,
        z: 1.66,
        colour: dark,
      })
  } else {
    for (const side of [-1, 1])
      k.box(0.06, 0.96, 1.68, { x: side * 3.02, y: 1.65, colour: 0x354550 })
  }
  k.projectBoxUVs(6)

  const gable = new THREE.Shape()
  gable.moveTo(-halfDepth, H)
  gable.lineTo(0, ridge)
  gable.lineTo(halfDepth, H)
  gable.closePath()
  k.add(new THREE.ExtrudeGeometry(gable, { depth: W, bevelEnabled: false }), {
    x: -W / 2,
    ry: Math.PI / 2,
    colour: 0xcdd2ce,
    dispose: true,
  })

  // A single folded profile keeps both roof slopes joined at the ridge.
  const roof = new THREE.Shape()
  roof.moveTo(-roofEdge, eaves)
  roof.lineTo(0, ridge)
  roof.lineTo(roofEdge, eaves)
  roof.lineTo(roofEdge, eaves + 0.085)
  roof.lineTo(0, ridge + 0.085)
  roof.lineTo(-roofEdge, eaves + 0.085)
  roof.closePath()
  k.add(
    new THREE.ExtrudeGeometry(roof, { depth: roofLength, bevelEnabled: false }),
    { x: -roofLength / 2, ry: Math.PI / 2, colour: 0x485359, dispose: true },
  )
  if (detail === 'high') {
    const pitch = Math.atan(roofRise / halfDepth)
    const slopeLength = Math.hypot(roofEdge, ridge - eaves)
    for (const side of [-1, 1]) {
      for (let i = -5; i <= 5; i++)
        k.box(0.04, 0.045, slopeLength - 0.06, {
          x: i * 0.6,
          y: (ridge + eaves) / 2 + 0.1,
          z: (side * roofEdge) / 2,
          rx: side * pitch,
          colour: 0x687880,
        })
    }
    k.box(roofLength - 0.04, 0.09, 0.16, { y: ridge + 0.092, colour: flashing })
  }
  return k.build()
}

/** Marshal cabin — the small building beside the flag post. */
export const marshalCabin = defineProp<CabinOptions>(models.marshalCabin, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/cabin/' + detail,
  materialKey: 'env/furniture',
  build: marshalCabinGeometry,
  surface: furnitureMaterial,
})
