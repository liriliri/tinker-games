import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

const width = 7.6
const depth = 5.4
const front = depth / 2
const sideWall = width / 2
const sill = 0.99
const head = 2.55
const eaves = 2.98
const rise = 0.57

const cladding = 0xd0d3d5
const concrete = 0xaeb3b7
const trim = 0xaeb8bf
const frame = 0x424b52
const roof = 0x535960

function addRoof(kit: Kit, high: boolean) {
  const edge = front + 0.2
  const span = width + 0.4
  const profile = new THREE.Shape()
  profile.moveTo(-edge, eaves - 0.18)
  profile.lineTo(edge, eaves - 0.18)
  profile.lineTo(edge, eaves)
  profile.lineTo(0, eaves + rise)
  profile.lineTo(-edge, eaves)
  profile.closePath()
  kit.add(
    new THREE.ExtrudeGeometry(profile, { depth: span, bevelEnabled: false }),
    { x: -span / 2, ry: Math.PI / 2, colour: roof, dispose: true },
  )

  if (!high) return
  const pitch = Math.atan2(rise, edge)
  for (const side of [-1, 1]) {
    kit.box(span - 0.06, 0.24, 0.12, {
      y: eaves - 0.09,
      z: side * (edge + 0.035),
      colour: trim,
    })
    for (const end of [-1, 1]) {
      kit.box(0.085, 0.095, (edge - 0.025) / Math.cos(pitch), {
        x: end * (span / 2 + 0.022),
        y: eaves + rise / 2 + 0.012,
        z: (side * (edge + 0.025)) / 2,
        rx: side * pitch,
        colour: trim,
      })
    }
  }
}

function addServingFront(kit: Kit, high: boolean) {
  const postWidth = 0.17
  const opening = (width - postWidth * 3) / 2
  const halfPitch = (opening + postWidth) / 2
  const height = head - sill

  kit.box(width, sill - 0.15, 0.25, {
    y: (sill + 0.15) / 2,
    z: front - 0.125,
    colour: concrete,
  })
  kit.box(width, eaves - head, 0.25, {
    y: (eaves + head) / 2,
    z: front - 0.125,
    colour: cladding,
  })
  kit.box(width - 0.09, 0.085, 0.59, {
    y: sill + 0.025,
    z: front + 0.13,
    colour: 0x353d43,
  })
  kit.box(width - 0.12, 0.09, 0.64, {
    y: head + 0.21,
    z: front + 0.21,
    rx: 0.055,
    colour: cladding,
  })
  for (const x of [(postWidth - width) / 2, 0, (width - postWidth) / 2]) {
    kit.box(postWidth, height, 0.25, {
      x,
      y: (head + sill) / 2,
      z: front - 0.125,
      colour: trim,
    })
  }
  for (const side of [-1, 1]) {
    const x = side * halfPitch
    // Recessed service interior and the two fixed, raised hatch assemblies.
    kit.box(opening, height, 0.14, {
      x,
      y: (head + sill) / 2,
      z: front - 0.54,
      colour: 0x30383e,
    })
    if (high) {
      kit.box(opening - 0.06, 0.14, 0.38, {
        x,
        y: sill + 0.31,
        z: front - 0.38,
        colour: 0x596169,
      })
    }
    const hatchWidth = opening - 0.09
    const reach = 1.03
    const tilt = 0.13
    const hingeY = head - 0.08
    const hingeZ = front + 0.014
    const hatch = (
      w: number,
      h: number,
      d: number,
      dx: number,
      offset: number,
      colour: number,
    ) =>
      kit.box(w, h, d, {
        x: x + dx,
        y: hingeY - Math.sin(tilt) * offset,
        z: hingeZ + Math.cos(tilt) * offset,
        rx: tilt,
        colour,
      })
    hatch(hatchWidth - 0.11, 0.025, reach - 0.11, 0, reach / 2, 0x515f69)
    if (!high) continue
    for (const edge of [-1, 1]) {
      hatch(
        0.055,
        0.062,
        reach,
        (edge * (hatchWidth - 0.055)) / 2,
        reach / 2,
        trim,
      )
    }
    for (const offset of [0.0275, reach - 0.0275]) {
      hatch(hatchWidth - 0.11, 0.062, 0.055, 0, offset, trim)
    }
  }
}

function addSides(kit: Kit, high: boolean) {
  for (const side of [-1, 1]) {
    const x = side * sideWall
    const wallDepth = depth - 0.25
    kit.box(0.23, eaves - 0.15, wallDepth, {
      x: x - side * 0.115,
      y: (eaves + 0.15) / 2,
      z: -0.125,
      colour: cladding,
    })
    if (high) {
      for (let i = 0; i < 9; i++) {
        const pitch = wallDepth / 9
        kit.box(0.027, 1.16, pitch - 0.018, {
          x,
          y: 0.74,
          z: (i - 4) * pitch - 0.125,
          colour: 0xaba7a1,
        })
      }
      kit.box(0.059, 0.51, 2.09, { x, y: 1.7, z: -1.34, colour: frame })
      for (let i = -1; i <= 1; i++) {
        kit.box(0.028, 0.42, 0.63, {
          x: x + side * 0.03,
          y: 1.7,
          z: -1.34 + i * 0.68,
          colour: 0x53616b,
        })
      }
    } else {
      kit.box(0.059, 0.51, 2.09, { x, y: 1.7, z: -1.34, colour: 0x53616b })
    }
  }

  kit.box(0.087, 2.22, 1.06, {
    x: sideWall + 0.015,
    y: 1.27,
    z: 1.26,
    colour: 0xa83934,
  })
  kit.box(0.047, 2.13, 0.94, {
    x: sideWall + 0.065,
    y: 1.225,
    z: 1.26,
    colour: 0xc1c4c7,
  })
  if (high) {
    kit.box(0.043, 0.035, 0.12, {
      x: sideWall + 0.105,
      y: 1.23,
      z: 1.6,
      colour: frame,
    })
  }
}

interface KioskOptions {
  detail?: 'high' | 'low'
}

export const concessionKiosk = defineProp<KioskOptions>(models.concessionKiosk, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/concessionKiosk/' + detail,
  materialKey: 'env/concessionKiosk',
  build({ detail = 'high' }: KioskOptions = {}) {
    const high = detail === 'high'
    const kit = new Kit()
    kit.box(width + 0.05, 0.15, depth + 0.05, { y: 0.075, colour: concrete })
    kit.box(width - 0.46, eaves - 0.15, 0.23, {
      y: (eaves + 0.15) / 2,
      z: -front + 0.115,
      colour: cladding,
    })
    kit.box(width - 0.46, 0.11, depth - 0.48, {
      y: 0.19,
      z: -0.01,
      colour: 0x666a6e,
    })
    addServingFront(kit, high)
    addSides(kit, high)
    addRoof(kit, high)
    return kit.build()
  },
  surface: () =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
})
