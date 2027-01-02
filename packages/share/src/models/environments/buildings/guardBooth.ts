import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

const width = 3.7
const depth = 3.3
const sill = 0.94
const head = 2.37
const eaves = 2.83
const right = width / 2
const front = depth / 2
const concrete = 0xb2b5b9
const cladding = 0xd0d3d5
const aluminum = 0xa7afb6
const frame = 0x4b535b
const red = 0xaa272e

interface GuardBoothOptions {
  detail?: 'high' | 'low'
}

function addGlazing(kit: Kit, high: boolean) {
  const height = head - sill
  const y = (sill + head) / 2
  const frontSpan = width - 0.2
  const sideSpan = 1.42
  const sideCenter = front - 0.1 - sideSpan / 2
  kit.box(frontSpan, height, 0.12, { y, z: front - 0.06, colour: frame })
  kit.box(0.12, height, sideSpan, {
    x: right - 0.06,
    y,
    z: sideCenter,
    colour: frame,
  })
  if (high) {
    for (let i = 0; i < 3; i++) {
      const pitch = frontSpan / 3
      kit.box(pitch - 0.045, height - 0.085, 0.035, {
        x: (i - 1) * pitch,
        y,
        z: front + 0.013,
        colour: [0x56636e, 0x48545f, 0x3d4954][i],
      })
    }
    for (const offset of [-0.25, 0.25]) {
      kit.box(0.035, height - 0.085, sideSpan / 2 - 0.045, {
        x: right + 0.013,
        y,
        z: sideCenter + offset * sideSpan,
        colour: 0x46535d,
      })
    }
  } else {
    kit.box(frontSpan - 0.08, height - 0.085, 0.035, {
      y,
      z: front + 0.013,
      colour: 0x48545f,
    })
    kit.box(0.035, height - 0.085, sideSpan - 0.08, {
      x: right + 0.013,
      y,
      z: sideCenter,
      colour: 0x46535d,
    })
  }
  for (const x of [-right + 0.053, right - 0.053]) {
    kit.box(0.106, height, 0.085, { x, y, z: front - 0.045, colour: aluminum })
  }
  kit.box(width + 0.08, 0.061, 0.15, {
    y: sill,
    z: front - 0.01,
    colour: aluminum,
  })
  kit.box(0.13, 0.055, sideSpan + 0.06, {
    x: right - 0.012,
    y: sill + 0.006,
    z: sideCenter - 0.024,
    colour: aluminum,
  })
}

function buildBooth({ detail = 'high' }: GuardBoothOptions = {}) {
  const high = detail === 'high'
  const kit = new Kit()
  const doorZ = -0.6
  const rearSideSpan = depth - 1.52
  const rearSideZ = -front + rearSideSpan / 2
  kit.box(width, sill, depth, { y: sill / 2, colour: concrete })
  kit.box(width, eaves - head, depth, {
    y: (eaves + head) / 2,
    colour: cladding,
  })
  kit.box(0.16, head - sill, depth - 0.115, {
    x: -right + 0.08,
    y: (head + sill) / 2,
    z: -0.0575,
    colour: cladding,
  })
  kit.box(width - 0.32, head - sill, 0.16, {
    y: (head + sill) / 2,
    z: -front + 0.08,
    colour: cladding,
  })
  kit.box(0.16, head - sill, rearSideSpan, {
    x: right - 0.08,
    y: (head + sill) / 2,
    z: rearSideZ,
    colour: cladding,
  })

  addGlazing(kit, high)
  kit.box(0.095, 2.3, 0.99, {
    x: right + 0.015,
    y: 1.15,
    z: doorZ,
    colour: red,
  })
  kit.box(0.047, 2.19, 0.81, {
    x: right + 0.071,
    y: 1.095,
    z: doorZ,
    colour: 0xa4a9ae,
  })
  if (high) {
    kit.box(0.06, 0.035, 0.135, {
      x: right + 0.118,
      y: 1.04,
      z: doorZ + 0.28,
      colour: 0xdde0e2,
    })
  }

  kit.box(width + 0.84, 0.16, depth + 0.78, {
    y: eaves + 0.044,
    colour: aluminum,
  })
  kit.box(width + 0.27, 0.14, depth + 0.29, {
    y: eaves + 0.18,
    z: 0.07,
    colour: 0x535961,
  })
  for (const [z, colour] of [
    [-0.94, frame],
    [-1.57, red],
  ] as const) {
    kit.cyl(0.073, 1.03, high ? 16 : 6, {
      x: right + 0.63,
      y: 0.515,
      z,
      colour,
    })
  }
  if (high) {
    for (let i = -14; i <= 14; i++) {
      kit.box(0.014, 0.34, 0.018, {
        x: i * 0.12,
        y: head + 0.21,
        z: front + 0.003,
        colour: 0xbdc3c8,
      })
    }
    for (let i = -12; i <= 12; i++) {
      kit.box(0.018, 0.34, 0.014, {
        x: right + 0.003,
        y: head + 0.21,
        z: i * 0.12,
        colour: 0xbdc3c8,
      })
    }
  }
  return kit.build()
}

export const guardBooth = defineProp<GuardBoothOptions>(models.guardBooth, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/guardBooth/' + detail,
  materialKey: 'env/guardBooth',
  build: buildBooth,
  surface: () =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 }),
})
