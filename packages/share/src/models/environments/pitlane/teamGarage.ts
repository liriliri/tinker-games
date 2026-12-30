import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import { defineProp } from '../../defineModel'
import models from './models'

const bayCount = { label: 'Garage bays', initial: 5, min: 1, max: 20, step: 1 }
const bayPitch = 5.8
const pierWidth = 0.62
const depth = 12
const eaves = 4.9
const rise = 0.9
const doorHeight = 3.95

export function teamGarageFootprint(count: number) {
  return { width: count * bayPitch + pierWidth + 0.48, depth: depth + 0.6 }
}
const concrete = 0xb3b6b8
const cladding = 0xd5d8db
const roof = 0x51565c
const steel = 0xb8bec3
const frame = 0x555c63
const glass = 0x353e47

function addRoof(kit: Kit, width: number, detail: DetailLevel) {
  const gable = new THREE.Shape()
  gable.moveTo(-depth / 2, 0)
  gable.lineTo(depth / 2, 0)
  gable.lineTo(0, rise)
  gable.closePath()
  kit.add(
    new THREE.ExtrudeGeometry(gable, { depth: width, bevelEnabled: false }),
    {
      x: -width / 2,
      y: eaves,
      ry: Math.PI / 2,
      colour: cladding,
      dispose: true,
    },
  )

  const overhang = 0.18
  // Stop both tilted panels short of the ridge so their end caps do not overlap.
  const ridgeGap = 0.035
  const angle = Math.atan2(rise, depth / 2)
  const slopeLength = (depth / 2 + overhang - ridgeGap) / Math.cos(angle)
  for (const side of [-1, 1]) {
    const z = (side * (depth / 2 + overhang + ridgeGap)) / 2
    const y = eaves + rise - Math.abs(z) * Math.tan(angle)
    kit.box(width + 2 * overhang, 0.14, slopeLength, {
      y,
      z,
      rx: side * angle,
      colour: roof,
    })
    kit.box(width + 2 * overhang, 0.46, 0.17, {
      y: eaves - 0.21,
      z: side * (depth / 2 + overhang),
      colour: cladding,
    })
    // Let the flashing wrap the panel edge instead of sharing its end faces.
    for (const end of [-1, 1]) {
      kit.box(0.13, 0.17, slopeLength + 0.03, {
        x: end * (width / 2 + overhang - 0.035),
        y,
        z,
        rx: side * angle,
        colour: steel,
      })
    }
    if (detail === 'low') continue
    const seams = Math.round(width / 0.95)
    for (let i = 1; i < seams; i++) {
      kit.box(0.035, 0.022, slopeLength - 0.15, {
        x: (i / seams - 0.5) * width,
        y: y + 0.078,
        z,
        rx: side * angle,
        colour: 0x62686e,
      })
    }
  }
  kit.box(width + 2 * overhang + 0.09, 0.1, 0.21, {
    y: eaves + rise + 0.045,
    colour: roof,
  })
}

function addAirHandler(kit: Kit, x: number, detail: DetailLevel) {
  const z = 1.6
  const y = eaves + rise - (z * rise) / (depth / 2)
  kit.box(2.85, 0.34, 1.85, { x, y: y + 0.13, z, colour: 0x848b92 })
  kit.box(2.66, 0.57, 1.65, { x, y: y + 0.58, z, colour: cladding })
  kit.box(2.46, 0.42, 0.035, { x, y: y + 0.58, z: z + 0.83, colour: frame })
  if (detail === 'low') return
  for (let i = 0; i < 5; i++) {
    kit.box(2.42, 0.043, 0.09, {
      x,
      y: y + 0.416 + i * 0.082,
      z: z + 0.86,
      colour: steel,
    })
  }
  for (const offset of [-0.41, 0.41]) {
    kit.box(0.045, 0.44, 0.05, {
      x: x + offset,
      y: y + 0.58,
      z: z + 0.91,
      colour: cladding,
    })
  }
  for (const offset of [-0.65, 0.65]) {
    kit.cyl(0.49, 0.04, 20, { x: x + offset, y: y + 0.88, z, colour: frame })
    if (detail === 'high') {
      for (let i = -3; i <= 3; i++) {
        const dz = i * 0.13
        kit.box(2 * Math.sqrt(0.47 ** 2 - dz ** 2), 0.025, 0.028, {
          x: x + offset,
          y: y + 0.91,
          z: z + dz,
          colour: steel,
        })
      }
    }
  }
}

function addEndWalls(kit: Kit, width: number, detail: DetailLevel) {
  for (const side of [-1, 1]) {
    // Recess the wall panels between the front piers and rear wall.
    const x = side * (width / 2 - 0.045)
    kit.box(0.24, 3.05, depth - 0.65, {
      x: x - side * 0.12,
      y: 1.525,
      colour: concrete,
    })
    kit.box(0.24, eaves - 3.05, depth - 0.65, {
      x: x - side * 0.12,
      y: (eaves + 3.05) / 2,
      colour: cladding,
    })
    for (const z of [-3.25, 2.65]) {
      kit.box(0.055, 0.72, 3.65, { x, y: 3.2, z, colour: frame })
      for (let pane = -1; pane <= 1; pane++) {
        kit.box(0.026, 0.57, 1.14, {
          x: x + side * 0.03,
          y: 3.2,
          z: z + pane * 1.19,
          colour: glass,
        })
      }
      kit.box(0.075, 2.19, 1.07, { x, y: 1.095, z, colour: 0x66302e })
      kit.box(0.045, 2.1, 0.92, {
        x: x + side * 0.047,
        y: 1.05,
        z,
        colour: 0xa83531,
      })
      if (detail === 'high') {
        kit.box(0.06, 0.055, 0.15, {
          x: x + side * 0.08,
          y: 1.04,
          z: z + side * 0.27,
          colour: steel,
        })
      }
    }
    if (detail === 'low') continue
    for (let i = -5; i <= 5; i++) {
      kit.box(0.025, eaves - 3.57, 0.025, {
        x,
        y: (eaves + 3.57) / 2,
        z: i * 0.95,
        colour: 0xb8bec3,
      })
    }
  }
}

function buildGarage(count: number, detail: DetailLevel) {
  const kit = new Kit()
  const width = count * bayPitch + pierWidth
  const front = depth / 2
  const opening = bayPitch - pierWidth
  kit.box(width, eaves, 0.35, {
    y: eaves / 2,
    z: -front + 0.175,
    colour: concrete,
  })
  for (let i = 0; i <= count; i++) {
    kit.box(pierWidth, eaves, 0.55, {
      x: (i - count / 2) * bayPitch,
      y: eaves / 2,
      z: front - 0.24,
      colour: concrete,
    })
  }
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5 - count / 2) * bayPitch
    kit.box(opening, eaves - doorHeight, 0.35, {
      x,
      y: (eaves + doorHeight) / 2,
      z: front - 0.175,
      colour: concrete,
    })
    kit.box(opening, doorHeight, 0.18, {
      x,
      y: doorHeight / 2,
      z: front - 0.25,
      colour: frame,
    })
    const shutterWidth = opening - 0.16
    const shutterHeight = doorHeight - 0.1
    kit.box(shutterWidth, shutterHeight, 0.1, {
      x,
      y: shutterHeight / 2,
      z: front - 0.17,
      colour: steel,
    })
    const slats = detail === 'high' ? 28 : 16
    if (detail === 'low') continue
    const pitch = shutterHeight / slats
    for (let j = 0; j < slats; j++) {
      kit.box(shutterWidth - 0.02, pitch * 0.78, 0.028, {
        x,
        y: (j + 0.5) * pitch,
        z: front - 0.116,
        colour: 0xc9ced2,
      })
    }
  }

  addEndWalls(kit, width, detail)
  addRoof(kit, width, detail)
  const units = Math.ceil(count / 2)
  for (let i = 0; i < units; i++) {
    addAirHandler(kit, ((i + 0.5) / units - 0.5) * count * bayPitch, detail)
  }
  return kit.build()
}

export const teamGarage = defineProp<{
  bayCount?: number
  detail?: DetailLevel
}>(models.teamGarage, {
  parameters: { bayCount, ...DETAIL_PARAMETERS },
  geometryKey: () => undefined,
  materialKey: 'env/teamGarage',
  build({ bayCount: requested = bayCount.initial, detail = DEFAULT_DETAIL }) {
    const count = Number.isFinite(requested)
      ? THREE.MathUtils.clamp(Math.round(requested), bayCount.min, bayCount.max)
      : bayCount.initial
    return buildGarage(count, detail)
  },
  surface: () =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
})
