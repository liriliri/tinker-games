import * as THREE from 'three'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

const width = 28
const depth = 17
const eaves = 6.45
const rise = 1.1
const front = depth / 2
const dockHeight = 1.1
const shutterHeight = 4.05
const shutterWidth = 4.6

const concrete = 0xa9aaab
const cladding = 0xc9ced0
const trim = 0xdde0e2
const charcoal = 0x41494f
const safetyYellow = 0xe6ac35

function addRoof(kit: Kit) {
  const profile = new THREE.Shape()
  const edge = front + 0.27
  profile.moveTo(-edge, eaves - 0.24)
  profile.lineTo(edge, eaves - 0.24)
  profile.lineTo(edge, eaves)
  profile.lineTo(0, eaves + rise)
  profile.lineTo(-edge, eaves)
  profile.closePath()

  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: width + 0.56,
    bevelEnabled: false,
  }).rotateY(Math.PI / 2)
  kit.add(geometry, {
    x: -width / 2 - 0.28,
    colour: 0x5d646a,
    dispose: true,
  })
  for (const side of [-1, 1]) {
    kit.box(width + 0.52, 0.35, 0.18, {
      y: eaves - 0.17,
      z: side * (edge + 0.045),
      colour: trim,
    })
  }
  for (const x of [-8.8, 0, 8.8]) {
    kit.box(3.7, 0.12, 0.88, { x, y: eaves + rise + 0.01, colour: charcoal })
    kit.box(3.52, 0.14, 0.72, {
      x,
      y: eaves + rise + 0.105,
      colour: 0x819ba7,
    })
  }
}

function addDock(kit: Kit, detail: DetailLevel) {
  kit.box(width - 0.44, dockHeight, 0.72, {
    y: dockHeight / 2,
    z: front + 0.36,
    colour: concrete,
  })
  for (const x of [-9.3, -3.1, 3.1, 9.3]) {
    const sill = dockHeight + 0.065
    kit.box(shutterWidth + 0.34, shutterHeight + 0.24, 0.12, {
      x,
      y: sill + shutterHeight / 2,
      z: front + 0.035,
      colour: charcoal,
    })
    kit.box(shutterWidth, shutterHeight, 0.09, {
      x,
      y: sill + shutterHeight / 2,
      z: front + 0.105,
      colour: 0xa9b2b9,
    })
    kit.box(shutterWidth + 0.52, 0.21, 0.84, {
      x,
      y: sill + shutterHeight + 0.28,
      z: front + 0.32,
      colour: trim,
    })
    kit.box(2.1, 0.12, 0.46, {
      x,
      y: dockHeight + 0.035,
      z: front + 0.37,
      colour: charcoal,
    })
    for (const offset of [-1.27, 1.27]) {
      kit.box(0.28, 0.42, 0.13, {
        x: x + offset,
        y: 0.76,
        z: front + 0.61,
        colour: charcoal,
      })
    }
    if (detail === 'low') continue
    const slats = detail === 'high' ? 25 : 14
    for (let i = 1; i < slats; i++) {
      kit.box(shutterWidth - 0.025, 0.033, 0.024, {
        x,
        y: sill + (i * shutterHeight) / slats,
        z: front + 0.152,
        colour: 0x909ba4,
      })
    }
    for (const offset of [-2.68, 2.68]) {
      kit.cyl(0.075, 0.88, 10, {
        x: x + offset,
        y: dockHeight + 0.44,
        z: front + 0.32,
        colour: safetyYellow,
      })
    }
  }
}

function addWalls(kit: Kit, detail: DetailLevel) {
  kit.box(width, dockHeight, depth, { y: dockHeight / 2, colour: concrete })
  kit.box(width - 0.08, eaves - dockHeight, depth - 0.03, {
    y: (eaves + dockHeight) / 2,
    colour: cladding,
  })
  for (const side of [-1, 1]) {
    const x = (side * width) / 2
    kit.box(0.09, 2.2, 1.15, { x, y: 1.1, z: 5.5, colour: charcoal })
    kit.box(0.045, 2.07, 1.01, {
      x: x + side * 0.05,
      y: 1.035,
      z: 5.5,
      colour: 0xa04439,
    })
    for (const z of [-5.4, 0, 5.4]) {
      kit.box(0.08, 0.78, 4.6, { x, y: 4.85, z, colour: charcoal })
      for (let i = -2; i <= 2; i++) {
        kit.box(0.035, 0.63, 0.84, {
          x: x + side * 0.048,
          y: 4.85,
          z: z + i * 0.9,
          colour: 0x657782,
        })
      }
    }
    if (detail === 'low') continue
    for (let i = -8; i <= 8; i++) {
      for (const [y, height] of [
        [2.78, 3.35],
        [5.84, 1.12],
      ]) {
        kit.box(0.025, height, 0.04, {
          x: x - side * 0.032,
          y,
          z: i * 0.94,
          colour: 0xb0b7ba,
        })
      }
    }
  }
}

export const logisticsWarehouse = defineProp<{ detail?: DetailLevel }>(
  models.logisticsWarehouse,
  {
    parameters: DETAIL_PARAMETERS,
    geometryKey: ({ detail = DEFAULT_DETAIL }) =>
      `env/logisticsWarehouse/${detail}`,
    materialKey: 'env/logisticsWarehouse',
    build({ detail = DEFAULT_DETAIL }) {
      const kit = new Kit()
      addWalls(kit, detail)
      addRoof(kit)
      addDock(kit, detail)
      return kit.build()
    },
    surface: () =>
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  },
)
