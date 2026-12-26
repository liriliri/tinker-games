import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

interface MarqueeOptions {
  detail?: 'high' | 'low'
}

export function marqueeGeometry({
  detail = 'high',
}: MarqueeOptions = {}): THREE.BufferGeometry {
  const k = new Kit(0.3)
  const width = 12
  const depth = 8
  const eaves = 2.65
  const ridge = 4.25
  const roofEdge = width / 2 + 0.22
  const canvas = 0xf1eee4
  const trim = 0x18515a
  const frame = 0x949b9e

  const gold = 0xf4b437
  const dark = 0x192e37
  const high = detail === 'high'

  // Three slashes form the same mark on the canopy, backdrop and counters.
  function mark(x: number, y: number, z: number, scale: number, ink: number) {
    for (const i of [-1, 0, 1])
      k.box(0.27 * scale, 0.73 * scale, 0.035, {
        x: x + i * 0.42 * scale,
        y,
        z,
        rz: -0.42,
        colour: i === 1 ? gold : ink,
      })
  }

  const roof = new THREE.Shape()
  roof.moveTo(-roofEdge, eaves)
  roof.lineTo(0, ridge)
  roof.lineTo(roofEdge, eaves)
  roof.lineTo(roofEdge, eaves + 0.06)
  roof.lineTo(0, ridge + 0.06)
  roof.lineTo(-roofEdge, eaves + 0.06)
  roof.closePath()
  k.add(
    new THREE.ExtrudeGeometry(roof, {
      depth: depth + 0.36,
      bevelEnabled: false,
    }),
    {
      z: -depth / 2 - 0.18,
      colour: canvas,
      dispose: true,
    },
  )

  const gable = new THREE.Shape()
  gable.moveTo(-width / 2, eaves + 0.055)
  gable.lineTo(0, ridge)
  gable.lineTo(width / 2, eaves + 0.055)
  gable.closePath()
  const endPanel = new THREE.ExtrudeGeometry(gable, {
    depth: 0.035,
    bevelEnabled: false,
  })
  for (const z of [-depth / 2, depth / 2]) {
    k.add(endPanel, { z: z - 0.0175, colour: canvas })
    k.box(width, 0.24, 0.06, { y: eaves - 0.065, z, colour: trim })
  }
  endPanel.dispose()
  mark(0, 3.32, 4.03, 1.15, trim)
  mark(0, 3.32, -4.03, 1.15, trim)

  if (high) {
    const pitch = Math.atan2(ridge - eaves, roofEdge)
    const slope = Math.hypot(roofEdge, ridge - eaves)
    for (const side of [-1, 1]) {
      for (const z of [-4, -2, 0, 2, 4])
        k.box(slope - 0.1, 0.04, 0.085, {
          x: (side * roofEdge) / 2,
          y: (ridge + eaves) / 2 + 0.07,
          z,
          rz: -side * pitch,
          colour: 0xd2cfc5,
        })
      // Valance piping and paired braces at the open entrance.
      k.box(width - 0.04, 0.05, 0.08, {
        y: eaves - 0.2,
        z: side * 4,
        colour: gold,
      })
      k.box(0.09, 1.28, 0.08, {
        x: side * 5.48,
        y: 2.07,
        z: 3.9,
        rz: (side * Math.PI) / 4,
        colour: frame,
      })
    }
  }

  for (const x of [-width / 2 + 0.1, width / 2 - 0.1]) {
    for (const z of [-depth / 2 + 0.1, 0, depth / 2 - 0.1]) {
      const foot = high ? 0.19 : 0
      k.box(0.1, eaves - foot, 0.1, {
        x,
        y: (eaves + foot) / 2,
        z,
        colour: frame,
      })
      if (high) k.box(0.35, foot, 0.36, { x, y: foot / 2, z, colour: dark })
    }
    k.box(0.06, 0.24, depth - 0.06, { x, y: eaves - 0.065, colour: trim })
    // The hem meets the canvas at its edge so their faces cannot z-fight.
    k.box(0.055, 1, depth - 0.25, { x, y: 0.68, colour: canvas })
    k.box(0.055, 0.1, depth - 0.25, { x, y: 0.13, colour: trim })
  }
  k.box(width - 0.3, 2.4, 0.06, {
    y: 1.28,
    z: -depth / 2 + 0.13,
    colour: canvas,
  })

  // A continuous deck and a recessed sponsor display behind reception.
  k.box(11.68, 0.08, 7.92, { y: 0.04, z: 0.12, colour: 0x485860 })
  k.box(5.9, 2.2, 0.1, { y: 1.25, z: -3.8, colour: trim })
  mark(0, 1.33, -3.74, 1.7, canvas)
  if (high) {
    k.box(3.9, 0.024, 7.72, { y: 0.092, z: 0.15, colour: trim })
    for (const side of [-1, 1]) {
      k.box(0.075, 0.02, 7.68, {
        x: side * 1.84,
        y: 0.114,
        z: 0.15,
        colour: gold,
      })
      for (let row = 0; row < 4; row++)
        for (let col = 0; col < 3; col++)
          if ((row + col) % 2 === 0)
            k.box(0.46, 0.46, 0.04, {
              x: side * (3.55 + col * 0.46),
              y: 0.6 + row * 0.46,
              z: -3.83,
              colour: trim,
            })
    }
  }
  for (const x of [-3.9, 3.9]) {
    k.box(2.2, 1.005, 0.65, { x, y: 0.5825, z: 2.75, colour: trim })
    k.box(2.3, 0.06, 0.73, { x, y: 1.115, z: 2.75, colour: canvas })
    if (high) {
      mark(x, 0.64, 3.085, 0.7, canvas)
      k.box(2.16, 0.06, 0.04, { x, y: 0.21, z: 3.09, colour: gold })
      const terminal = x * 0.9
      k.box(0.42, 0.036, 0.28, { x: terminal, y: 1.163, z: 2.74, colour: dark })
      k.box(0.08, 0.24, 0.08, { x: terminal, y: 1.29, z: 2.74, colour: frame })
      k.box(0.69, 0.44, 0.09, { x: terminal, y: 1.55, z: 2.79, colour: dark })
      k.box(0.61, 0.36, 0.025, {
        x: terminal,
        y: 1.55,
        z: 2.84,
        colour: 0x548998,
      })
      for (let i = 0; i < 3; i++)
        k.box(0.4, 0.04, 0.28, {
          x: x * 1.14,
          y: 1.165 + i * 0.04,
          z: 2.84,
          ry: i * 0.1,
          colour: i === 1 ? canvas : gold,
        })
    }
  }
  return k.build()
}

export function marqueeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    envMapIntensity: 0.65,
  })
}

export const marquee = defineProp<MarqueeOptions>(models.marquee, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/marquee/' + detail,
  materialKey: 'env/marqueeMat',
  build: marqueeGeometry,
  surface: marqueeMaterial,
})
