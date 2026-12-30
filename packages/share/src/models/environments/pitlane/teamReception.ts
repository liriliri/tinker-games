import * as THREE from 'three'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import { Kit, type KitAddOptions } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

const width = 18
const depth = 17
const front = depth / 2
const groundFloor = 3.9
const roofDeck = 7.45
const concrete = 0xb8bdc2
const cladding = 0xd1d5d9
const trim = 0xa7aeb5
const graphite = 0x515c66
const red = 0xb9232d

function addEntrance(kit: Kit, detail: DetailLevel) {
  const lobbyWidth = 12.1
  const leftWall = 4.15
  const rightWall = width - lobbyWidth - leftWall
  const lobbyX = (leftWall - rightWall) / 2
  const entranceZ = front - 1.18
  kit.box(width, groundFloor, depth - 1.35, {
    y: groundFloor / 2,
    z: -0.675,
    colour: concrete,
  })
  kit.box(leftWall, groundFloor, 1.35, {
    x: (leftWall - width) / 2,
    y: groundFloor / 2,
    z: front - 0.675,
    colour: concrete,
  })
  kit.box(rightWall, groundFloor, 1.35, {
    x: (width - rightWall) / 2,
    y: groundFloor / 2,
    z: front - 0.675,
    colour: red,
  })
  kit.box(lobbyWidth, 0.54, 1.24, {
    x: lobbyX,
    y: groundFloor - 0.27,
    z: front - 0.62,
    colour: red,
  })

  const glassHeight = 3.27
  kit.box(lobbyWidth, glassHeight, 0.11, {
    x: lobbyX,
    y: glassHeight / 2 + 0.05,
    z: entranceZ,
    colour: graphite,
  })
  const pitch = lobbyWidth / 6
  for (let i = 0; i < 6; i++) {
    const x = lobbyX + (i - 2.5) * pitch
    kit.box(pitch - 0.08, 2.59, 0.06, {
      x,
      y: 1.38,
      z: entranceZ + 0.067,
      colour: i % 2 ? 0x597681 : 0x506b77,
    })
    kit.box(pitch - 0.08, 0.48, 0.05, {
      x,
      y: 3.035,
      z: entranceZ + 0.069,
      colour: 0x68828e,
    })
  }
  if (detail !== 'low') {
    for (const side of [-1, 1]) {
      kit.box(0.065, 0.43, 0.09, {
        x: lobbyX + side * 0.17,
        y: 1.2,
        z: entranceZ + 0.13,
        colour: trim,
      })
    }
  }

  const canopyDepth = 3.07
  const canopyFront = front + canopyDepth
  kit.box(width + 0.54, 0.42, canopyDepth + 0.65, {
    y: groundFloor - 0.11,
    z: (canopyFront + front - 0.65) / 2,
    colour: graphite,
  })
  kit.box(width + 0.58, 0.08, canopyDepth + 0.68, {
    y: groundFloor + 0.12,
    z: (canopyFront + front - 0.65) / 2,
    colour: 0x687179,
  })
  kit.box(0.36, 0.32, depth - 1.43, {
    x: width / 2 + 0.09,
    y: groundFloor - 0.11,
    z: 0.065,
    colour: trim,
  })
  if (detail !== 'low') {
    for (const offset of [-4, 0, 4]) {
      kit.box(0.74, 0.036, 0.17, {
        x: lobbyX + offset,
        y: groundFloor - 0.329,
        z: front + 0.38,
        colour: 0xe4e9eb,
      })
    }
  }
}

function addFacades(kit: Kit, detail: DetailLevel) {
  kit.box(width - 0.1, roofDeck - groundFloor, depth - 0.1, {
    y: (roofDeck + groundFloor) / 2,
    colour: cladding,
  })
  for (const side of [-1, 1]) {
    for (const alongX of [true, false]) {
      const span = alongX ? width : depth
      const face = (alongX ? depth : width) / 2
      const panel = (
        w: number,
        h: number,
        d: number,
        p: number,
        out: number,
        options: KitAddOptions,
      ) =>
        kit.box(w, h, d, {
          ...options,
          x: alongX ? p : side * (face + out),
          z: alongX ? side * (face + out) : p,
          ry: alongX ? 0 : Math.PI / 2,
        })
      const bays = 4
      const pitch = (span - 0.32) / bays
      for (let i = 0; i < bays; i++) {
        const p = (i + 0.5 - bays / 2) * pitch
        const gap = alongX ? 0.15 : 0.31
        panel(pitch - gap, 1.53, 0.14, p, 0, { y: 5.69, colour: graphite })
        for (const offset of [-0.25, 0.25]) {
          panel(
            (pitch - gap) / 2 - 0.055,
            1.37,
            0.06,
            p + offset * (pitch - gap),
            0.08,
            {
              y: 5.7,
              colour: offset < 0 ? 0x475964 : 0x4f616c,
            },
          )
        }
        panel(pitch - gap, 0.085, 0.18, p, 0.055, { y: 4.88, colour: trim })
        if (!alongX && detail !== 'low') {
          const sidePanel = side === 1 && i === bays - 1 ? red : cladding
          panel(pitch - 0.09, groundFloor - 0.13, 0.045, p, 0.017, {
            y: (groundFloor - 0.13) / 2 + 0.03,
            colour: sidePanel,
          })
        }
      }
      if (!alongX) {
        for (let i = 0; i <= bays; i++) {
          panel(0.14, roofDeck - 0.18, 0.13, (i - bays / 2) * pitch, 0.065, {
            y: roofDeck / 2,
            colour: trim,
          })
        }
      }
    }
  }
  // The red corner wraps onto the side at every detail level.
  kit.box(0.12, groundFloor - 0.08, 1.28, {
    x: width / 2 + 0.048,
    y: (groundFloor - 0.08) / 2,
    z: front - 0.64,
    colour: red,
  })
}

function addRoof(kit: Kit, detail: DetailLevel) {
  const roofWidth = width + 0.45
  const roofDepth = depth + 0.45
  const parapet = 0.23
  kit.box(roofWidth - 0.12, 0.18, roofDepth - 0.12, {
    y: roofDeck + 0.04,
    colour: 0x525a62,
  })
  for (const side of [-1, 1]) {
    kit.box(roofWidth, 0.58, parapet, {
      y: roofDeck + 0.14,
      z: (side * (roofDepth - parapet)) / 2,
      colour: cladding,
    })
    kit.box(parapet, 0.58, roofDepth - 2 * parapet, {
      x: (side * (roofWidth - parapet)) / 2,
      y: roofDeck + 0.14,
      colour: cladding,
    })
  }
  for (const [x, z] of [
    [-5.5, -4.7],
    [5.5, -4.7],
    [4.8, 4.25],
  ]) {
    kit.box(1.95, 0.22, 1.35, { x, y: roofDeck + 0.205, z, colour: trim })
    if (detail !== 'low') {
      kit.cyl(0.43, 0.06, 16, {
        x: x - 0.28,
        y: roofDeck + 0.335,
        z,
        colour: graphite,
      })
      kit.box(0.38, 0.19, 0.85, {
        x: x + 0.57,
        y: roofDeck + 0.38,
        z,
        colour: cladding,
      })
    }
  }
}

export const teamReception = defineProp<{ detail?: DetailLevel }>(
  models.teamReception,
  {
    parameters: DETAIL_PARAMETERS,
    geometryKey: ({ detail = DEFAULT_DETAIL }) => `env/teamReception/${detail}`,
    materialKey: 'env/teamReception',
    build({ detail = DEFAULT_DETAIL }) {
      const kit = new Kit()
      addEntrance(kit, detail)
      addFacades(kit, detail)
      addRoof(kit, detail)
      return kit.build()
    },
    surface: () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }),
  },
)
