import * as THREE from 'three'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { defineProp } from '../../defineModel'

interface CabinOptions {
  detail?: 'high' | 'low'
}

export function marshalCabinGeometry({
  detail = 'high',
}: CabinOptions = {}): THREE.BufferGeometry {
  const k = new Kit(0.35)
  const high = detail === 'high'
  const width = 2.48
  const depth = 2.58
  const wall = 0xe2e5e8
  const frame = 0x42484f
  const trim = 0x636a71
  const glass = 0x202c33
  const orange = 0xf56c17
  const front = depth / 2
  const side = width / 2

  // Set the panel substrate behind the face of the corner posts.
  k.box(width - 0.035, 2.37, depth - 0.06, { y: 1.305, colour: wall })
  k.box(width + 0.04, 0.12, depth + 0.04, { y: 0.13, colour: frame })
  k.box(width + 0.04, 0.13, depth + 0.04, { y: 2.455, colour: frame })
  k.box(width + 0.26, 0.085, depth + 0.26, { y: 2.5625, colour: trim })
  k.box(width + 0.26, 0.028, depth + 0.26, { y: 2.619, colour: wall })
  for (const x of [-side, side]) {
    for (const z of [-front, front]) {
      k.box(0.105, 2.32, 0.105, { x, y: 1.31, z, colour: frame })
      k.box(0.2, 0.05, 0.2, { x, y: 0.025, z, colour: trim })
      k.box(0.09, 0.06, 0.09, { x, y: 0.06, z, colour: frame })
    }
  }

  // The face of each dark pane sits behind its frame, with a continuous sill.
  const paneBottom = 0.92
  const paneTop = 2.04
  const paneY = (paneBottom + paneTop) / 2
  const paneHeight = paneTop - paneBottom
  const paneWidth = width - 0.1
  k.box(paneWidth, paneHeight, 0.031, {
    y: paneY,
    z: front - 0.009,
    colour: glass,
  })
  for (const y of [paneBottom, paneTop]) {
    k.box(paneWidth, 0.045, 0.065, { y, z: front, colour: frame })
  }
  for (const x of [-1, 1]) {
    k.box(0.045, paneHeight, 0.063, {
      x: (x * (paneWidth - 0.045)) / 2,
      y: paneY,
      z: front,
      colour: frame,
    })
  }
  k.box(paneWidth, 0.028, 0.07, { y: 0.83, z: front, colour: trim })

  const accentZ = 0.94
  const accentWidth = 0.59
  for (const [bottom, top] of [
    [0.19, paneBottom],
    [paneTop, 2.39],
  ]) {
    k.box(0.027, top - bottom, accentWidth, {
      x: side - 0.008,
      y: (top + bottom) / 2,
      z: accentZ,
      colour: orange,
    })
  }
  k.box(0.032, paneHeight, accentWidth, {
    x: side - 0.008,
    y: paneY,
    z: accentZ,
    colour: glass,
  })
  for (const y of [paneBottom, paneTop]) {
    k.box(0.055, 0.045, accentWidth, { x: side, y, z: accentZ, colour: frame })
  }
  k.box(0.063, 2.18, 0.06, { x: side, y: 1.29, z: 0.625, colour: frame })

  const doorZ = 0.135
  k.box(0.043, 1.91, 0.91, { x: side, y: 1.105, z: doorZ, colour: frame })
  k.box(0.012, 1.78, 0.8, {
    x: side + 0.021,
    y: 1.105,
    z: doorZ,
    colour: 0x4c535b,
  })
  k.box(0.012, 0.99, 0.688, {
    x: side + 0.029,
    y: 1.47,
    z: doorZ,
    colour: 0x131b20,
  })
  k.box(0.009, 0.91, 0.61, {
    x: side + 0.036,
    y: 1.47,
    z: doorZ,
    colour: glass,
  })
  k.box(0.072, 0.03, 0.83, {
    x: side + 0.013,
    y: 0.186,
    z: doorZ,
    colour: 0xa4aab0,
  })
  k.box(0.051, 0.045, 0.97, { x: side, y: paneTop, z: -0.796, colour: frame })
  k.box(0.044, 0.044, 0.97, { x: side, y: 0.83, z: -0.796, colour: frame })
  k.box(0.041, 0.43, 0.5, { x: side + 0.004, y: 1.79, z: -0.75, colour: trim })
  k.box(0.018, 0.351, 0.427, {
    x: side + 0.027,
    y: 1.79,
    z: -0.75,
    colour: frame,
  })

  if (high) {
    for (let i = 0; i < 7; i++) {
      k.box(0.036, 0.022, 0.42, {
        x: side + 0.042,
        y: 1.64 + i * 0.049,
        z: -0.75,
        rz: -0.22,
        colour: 0x939ba4,
      })
    }
    const metal = 0xb8c0c8
    k.box(0.025, 0.145, 0.045, {
      x: side + 0.04,
      y: 1.04,
      z: 0.425,
      colour: metal,
    })
    k.box(0.065, 0.026, 0.12, {
      x: side + 0.067,
      y: 1.06,
      z: 0.378,
      colour: metal,
    })
    for (const y of [0.38, 1.33, 1.89]) {
      k.box(0.05, 0.075, 0.027, {
        x: side + 0.035,
        y,
        z: -0.315,
        colour: metal,
      })
    }
    k.box(0.13, 0.36, 0.28, { x: side + 0.09, y: 1.13, z: -0.93, colour: trim })
    k.box(0.024, 0.08, 0.037, {
      x: side + 0.168,
      y: 1.13,
      z: -0.88,
      colour: metal,
    })
    k.cyl(0.023, 2.22, 8, { x: side + 0.06, y: 1.32, z: -1.12, colour: frame })
    for (const y of [0.4, 1.61, 2.29]) {
      k.box(0.065, 0.035, 0.06, { x: side + 0.055, y, z: -1.12, colour: trim })
    }
    for (const x of [-0.67, 0.67]) {
      k.box(0.012, 2.19, 0.016, { x, y: 1.31, z: -front, colour: 0xbac1c7 })
    }
  }
  // Reserve the lower half of the texture for the plaque; the body uses solid vertex colours.
  k.uv.fill(0.75)
  k.add(new THREE.PlaneGeometry(0.52, 0.116), {
    x: side + 0.025,
    y: 1.46,
    z: -0.75,
    ry: Math.PI / 2,
    uv: [1, 0.5],
    dispose: true,
  })
  return k.build()
}

export function marshalCabinMaterial() {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.64,
    metalness: 0.05,
    map: drawCanvasTexture('marshal-cabin-plaque', 256, 112, (ctx) => {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 256, 112)
      ctx.fillStyle = '#e9ebed'
      ctx.fillRect(0, 56, 256, 56)
      ctx.fillStyle = '#25292f'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 25px sans-serif'
      ctx.fillText('MARSHAL CABIN', 128, 83)
    }),
  })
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
  materialKey: 'env/cabinMat',
  build: marshalCabinGeometry,
  surface: marshalCabinMaterial,
})
