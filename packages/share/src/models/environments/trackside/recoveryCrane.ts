import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

function addBeam(
  k: Kit,
  a: THREE.Vector3,
  b: THREE.Vector3,
  width: number,
  depth: number,
  colour: number,
) {
  const span = b.clone().sub(a)
  const len = span.length()
  const g = new THREE.BoxGeometry(width, len, depth)
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      span.normalize(),
    ),
  )
  const mid = a.clone().add(b).multiplyScalar(0.5)
  k.add(g, { x: mid.x, y: mid.y, z: mid.z, colour, dispose: true })
}

function addRod(
  k: Kit,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  colour: number,
) {
  const span = b.clone().sub(a)
  const len = span.length()
  const g = new THREE.CylinderGeometry(radius, radius, len, 6)
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      span.normalize(),
    ),
  )
  const mid = a.clone().add(b).multiplyScalar(0.5)
  k.add(g, { x: mid.x, y: mid.y, z: mid.z, colour, dispose: true })
}

interface CraneOptions {
  detail?: 'high' | 'low'
}

/**
 * Heavy trackside recovery crane inspired by f1-rain-race:
 * outrigger chassis, twin-wheel axles, cab, telescoping boom with hydraulic
 * cylinder, twin hoist cables, hook block, and aviation warning beacon.
 */
export function recoveryCraneGeometry({
  detail = 'high',
}: CraneOptions = {}): THREE.BufferGeometry {
  const high = detail === 'high'
  const k = new Kit(0.4)
  const bodyYellow = 0xd99a24
  const darkSteel = 0x3b4248
  const tyre = 0x1a1e22
  const glass = 0x254151
  const boomGrey = 0x6f767c
  const beaconRed = 0xe83b2c

  const chrome = 0xbec8ce
  const rz = Math.PI / 2

  // The wheels sit outside the frame rails, below the rotating upper carriage.
  const sides = [-1, 1]
  const axles = [-2.69, 0.06, 2.69]
  if (high) {
    k.box(2.58, 0.71, 9.76, { y: 1.08, colour: darkSteel })
    k.box(3.84, 0.19, 9.66, { y: 1.91, colour: boomGrey })
    k.box(3.68, 0.28, 9.55, { y: 1.69, colour: tyre })
    k.cyl(1.73, 0.25, 24, { y: 2.1, colour: darkSteel })
    k.cyl(1.61, 0.16, 24, { y: 2.25, colour: boomGrey })
    k.box(3.4, 0.28, 6.84, { y: 2.43, z: 0.4, colour: bodyYellow })
    for (const z of axles)
      k.cyl(0.26, 3.28, 10, { y: 0.85, z, rz, colour: tyre })
    for (const end of sides) {
      k.box(3.84, 0.43, 0.65, { y: 1.12, z: end * 4.97, colour: darkSteel })
      k.box(3.56, 0.15, 0.28, { y: 0.86, z: end * 5.1, colour: tyre })
      for (const side of sides) {
        k.box(0.63, 0.19, 0.07, {
          x: side * 1.48,
          y: 1.13,
          z: end * 5.31,
          colour: end > 0 ? beaconRed : chrome,
        })
        k.box(0.15, 0.19, 0.08, {
          x: side * 1.81,
          y: 1.13,
          z: end * 5.315,
          colour: 0xdd851c,
        })
      }
    }
  } else {
    k.box(3.7, 0.98, 10.6, { y: 1.33, colour: darkSteel })
    k.box(3.4, 0.57, 7.1, { y: 2.08, colour: bodyYellow })
  }

  for (const sx of sides) {
    for (const sz of sides) {
      const x = sx * 3
      const z = sz * 4.17
      k.box(2, 0.42, 0.52, { x: sx * 2, y: 1.15, z, colour: darkSteel })
      k.box(0.49, 0.78, 0.59, { x, y: 1.12, z, colour: bodyYellow })
      k.box(0.68, 0.15, 0.68, { x, y: 0.075, z, colour: tyre })
      if (high) {
        k.box(1.24, 0.57, 0.71, { x: sx * 1.55, y: 1.15, z, colour: boomGrey })
        k.cyl(0.14, 0.64, 10, { x, y: 0.44, z, colour: chrome })
        k.cyl(0.21, 0.12, 10, { x, y: 1.55, z, colour: darkSteel })
        for (const offset of [-0.135, 0.135])
          k.box(0.04, 0.73, 0.115, {
            x: x + sx * 0.25,
            y: 1.12,
            z: z + offset,
            rx: -0.34,
            colour: tyre,
          })
      } else {
        k.box(0.28, 0.6, 0.28, { x, y: 0.44, z, colour: boomGrey })
      }
    }
  }

  // Revolve a rounded sidewall and tread around the axle.
  const casing = high
    ? new THREE.LatheGeometry(
        [
          [0.42, -0.26],
          [0.68, -0.32],
          [0.8, -0.29],
          [0.86, -0.21],
          [0.86, 0.21],
          [0.8, 0.29],
          [0.68, 0.32],
          [0.42, 0.26],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        24,
      )
    : null
  for (const sx of sides) {
    for (const z of axles) {
      const wheel = { x: sx * 1.67, y: 0.86, z, rz, colour: tyre }
      if (!casing) {
        k.cyl(0.86, 0.62, 10, wheel)
        continue
      }
      k.add(casing, wheel)
      const hub = { y: 0.86, z, rz }
      k.cyl(0.445, 0.54, 20, { ...hub, x: wheel.x, colour: 0x9a9fa1 })
      k.cyl(0.365, 0.06, 20, { ...hub, x: sx * 1.93, colour: darkSteel })
      k.cyl(0.19, 0.14, 12, { ...hub, x: sx * 1.98, colour: boomGrey })
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        k.cyl(0.035, 0.06, 6, {
          x: sx * 1.98,
          y: 0.86 + 0.265 * Math.cos(a),
          z: z + 0.265 * Math.sin(a),
          rz,
          colour: chrome,
        })
      }
      // Alternating shoulder lugs leave the tyre sidewall exposed.
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12
        k.box(0.52, 0.064, 0.135, {
          x: wheel.x,
          y: 0.86 + 0.828 * Math.cos(a),
          z: z + 0.828 * Math.sin(a),
          rx: a,
          colour: 0x262a2c,
        })
      }
      k.box(0.67, 0.09, 1.66, { x: sx * 1.66, y: 1.77, z, colour: darkSteel })
    }
  }
  casing?.dispose()

  // Stacked counterweight, engine housing and offset operator cab.
  k.box(3.32, 1.16, 2.22, { y: 3.04, z: 2.6, colour: bodyYellow })
  k.box(3.42, 0.57, 0.79, { y: 2.72, z: 4.02, colour: darkSteel })
  k.box(3.36, 0.4, 0.75, { y: 3.15, z: 4.02, colour: boomGrey })
  k.box(1.36, 0.56, 2.26, { x: -1.35, y: 2.78, z: -1.42, colour: bodyYellow })
  k.box(1.41, 0.12, 2.18, { x: -1.35, y: 4.54, z: -1.27, colour: darkSteel })
  if (high) {
    // Profile in the YZ plane; the front windscreen rakes back toward the roof.
    const profile = new THREE.Shape()
    profile.moveTo(0.36, 3.03)
    profile.lineTo(2.53, 3.03)
    profile.lineTo(2.24, 4.51)
    profile.lineTo(0.36, 4.51)
    profile.closePath()
    const glazing = new THREE.ExtrudeGeometry(profile, {
      depth: 1.3,
      bevelEnabled: false,
    })
    const first = k.pos.length
    k.add(glazing, { x: -2, ry: rz, colour: glass, dispose: true })
    const sky = new THREE.Color(0x587687)
    const tint = new THREE.Color()
    for (let i = first; i < k.pos.length; i += 3) {
      tint.set(0x142329).lerp(sky, (k.pos[i + 1] - 3.03) / 1.48)
      tint.toArray(k.col, i)
    }
    for (const x of [-2, -0.7]) {
      addBeam(
        k,
        new THREE.Vector3(x, 3, -2.54),
        new THREE.Vector3(x, 4.51, -2.245),
        0.09,
        0.085,
        tyre,
      )
      for (const z of [-0.37, -1.04])
        k.box(0.08, 1.48, 0.075, { x, y: 3.77, z, colour: tyre })
    }
    k.box(1.39, 0.09, 2.22, { x: -1.35, y: 3.075, z: -1.44, colour: tyre })
    k.box(1.28, 0.06, 2.03, { x: -1.35, y: 4.62, z: -1.27, colour: bodyYellow })
    k.cyl(0.1, 0.17, 10, { x: -1.71, y: 4.73, z: -0.59, colour: 0xff851c })
    k.box(0.42, 0.045, 0.055, { x: -2.18, y: 4.35, z: -2.23, colour: tyre })
    k.box(0.14, 0.4, 0.21, { x: -2.34, y: 4.19, z: -2.23, colour: darkSteel })
    for (const z of [-1.7, -0.98])
      k.box(0.07, 1.49, 0.055, { x: -1.95, y: 1.17, z, colour: darkSteel })
    for (let i = 0; i < 5; i++)
      k.box(0.33, 0.056, 0.8, {
        x: -1.94,
        y: 0.5 + i * 0.32,
        z: -1.34,
        colour: chrome,
      })
    for (const sx of sides) {
      k.box(0.06, 0.72, 1.66, { x: sx * 1.68, y: 3.08, z: 2.58, colour: tyre })
      for (let i = 0; i < 6; i++)
        k.box(0.085, 0.045, 1.56, {
          x: sx * 1.72,
          y: 2.81 + i * 0.11,
          z: 2.58,
          colour: boomGrey,
        })
      for (const z of [0.16, 1.31, 2.46, 3.61])
        k.box(0.045, 0.96, 0.045, {
          x: sx * 1.84,
          y: 2.46,
          z,
          colour: bodyYellow,
        })
      for (const y of [2.51, 2.94])
        k.box(0.052, 0.052, 3.5, {
          x: sx * 1.84,
          y,
          z: 1.885,
          colour: bodyYellow,
        })
      k.box(0.19, 1.16, 1.49, {
        x: sx * 0.72,
        y: 2.94,
        z: 0.85,
        colour: darkSteel,
      })
    }
    k.box(3.16, 0.1, 2.05, { y: 3.66, z: 2.6, colour: boomGrey })
    k.cyl(0.125, 1.14, 10, { x: 1.25, y: 4.21, z: 1.87, colour: darkSteel })
    k.cyl(0.17, 0.74, 10, { x: 1.25, y: 4, z: 1.87, colour: boomGrey })
    // Access panels and recessed latches on the hydraulic reservoir.
    for (const z of [-2.17, -1.4, -0.63]) {
      k.box(0.05, 0.53, 0.72, { x: 1.62, y: 2.9, z, colour: darkSteel })
      k.box(0.06, 0.06, 0.18, { x: 1.66, y: 3.05, z, colour: chrome })
    }
    k.box(1.13, 0.07, 2.48, { x: 1.05, y: 3.24, z: -1.4, colour: bodyYellow })
    k.box(0.05, 0.33, 1.4, { x: -2.04, y: 2.8, z: -1.77, colour: 0xb87b18 })
    k.box(0.06, 0.055, 0.24, { x: -2.08, y: 2.9, z: -1.27, colour: tyre })
    for (const side of sides) {
      // Tow lugs and anti-slip strips on the front deck.
      k.box(0.82, 0.04, 1.42, {
        x: side * 1.27,
        y: 2.02,
        z: -3.94,
        colour: darkSteel,
      })
      for (const z of [-4.64, -3.31])
        k.box(0.05, 0.65, 0.05, {
          x: side * 1.76,
          y: 2.32,
          z,
          colour: bodyYellow,
        })
      k.box(0.055, 0.055, 1.38, {
        x: side * 1.76,
        y: 2.65,
        z: -3.975,
        colour: bodyYellow,
      })
      k.box(0.18, 0.26, 0.19, {
        x: side * 0.58,
        y: 1.14,
        z: -5.25,
        colour: bodyYellow,
      })
      k.box(0.99, 0.27, 0.04, {
        x: side * 1.11,
        y: 2.72,
        z: 4.417,
        colour: chrome,
      })
      for (let i = 0; i < 3; i++)
        k.box(0.145, 0.288, 0.026, {
          x: side * (0.81 + i * 0.3),
          y: 2.72,
          z: 4.44,
          rz: side * 0.46,
          colour: beaconRed,
        })
    }
    k.box(1.12, 0.71, 2.45, { x: 1.05, y: 2.88, z: -1.4, colour: boomGrey })
  } else {
    k.box(1.3, 1.46, 2.04, { x: -1.35, y: 3.77, z: -1.38, colour: glass })
  }

  // Telescoping multi-stage boom angled up and forward over the barrier.
  const boomY = 18.5
  const boomReach = 12.5
  const pt = (t: number) =>
    new THREE.Vector3(0, 3.04 + t * (boomY - 0.84), 1.0 - t * boomReach)

  addBeam(k, pt(0), pt(0.48), 1.16, 1.48, bodyYellow)
  addBeam(k, pt(0.46), pt(0.81), 0.9, 1.12, darkSteel)
  addBeam(k, pt(0.8), pt(1.0), 0.68, 0.78, boomGrey)

  // Hydraulic lift cylinder bracing the lower boom section.
  const ram = new THREE.Vector3(0, 2.4, -2.75)
  if (high) {
    // Paired hydraulic lines follow the first boom stage through retaining clips.
    for (const side of sides) {
      for (const offset of [0.24, 0.38]) {
        const shift = new THREE.Vector3(side * 0.61, 0, offset)
        addRod(k, pt(0.06).add(shift), pt(0.45).add(shift), 0.037, darkSteel)
      }
      for (const t of [0.065, 0.18, 0.31, 0.445]) {
        const { y, z } = pt(t)
        k.box(0.096, 0.09, 0.35, {
          x: side * 0.618,
          y,
          z: z + 0.31,
          rx: -0.615,
          colour: boomGrey,
        })
      }
    }
    const joint = ram.clone().lerp(pt(0.39), 0.58)
    addRod(k, ram, joint, 0.32, bodyYellow)
    addRod(k, joint, pt(0.39), 0.18, chrome)
    addBeam(k, pt(0.455), pt(0.485), 1.3, 1.6, darkSteel)
    addBeam(k, pt(0.788), pt(0.815), 1.02, 1.24, bodyYellow)
    k.cyl(0.35, 1.87, 16, { y: 3.14, z: 0.93, rz, colour: boomGrey })
  } else {
    addBeam(k, ram, pt(0.39), 0.45, 0.45, darkSteel)
  }

  // Boom head sheave block and twin steel hoist cables down to hook block.
  const tip = pt(1.0)
  k.box(0.95, 1.24, 1.56, { x: tip.x, y: tip.y, z: tip.z, colour: bodyYellow })
  const hookY = boomY * 0.44
  const cableZ = tip.z - 0.52
  if (high) {
    for (const sx of [-1, 1]) {
      addRod(
        k,
        new THREE.Vector3(sx * 0.17, tip.y, cableZ),
        new THREE.Vector3(sx * 0.13, hookY, cableZ),
        0.045,
        tyre,
      )
      k.cyl(0.44, 0.12, 12, {
        x: sx * 0.5,
        y: tip.y,
        z: tip.z - 0.22,
        rz,
        colour: darkSteel,
      })
      k.cyl(0.17, 0.12, 8, {
        x: sx * 0.6,
        y: tip.y,
        z: tip.z - 0.22,
        rz,
        colour: chrome,
      })
      k.cyl(0.2, 0.08, 10, {
        x: sx * 0.26,
        y: hookY,
        z: cableZ,
        rz,
        colour: darkSteel,
      })
    }
  } else {
    k.box(0.12, tip.y - hookY, 0.12, {
      y: (tip.y + hookY) / 2,
      z: cableZ,
      colour: tyre,
    })
  }
  k.add(
    new THREE.TorusGeometry(
      0.32,
      0.095,
      high ? 6 : 3,
      high ? 14 : 6,
      Math.PI * 1.65,
    ),
    {
      y: hookY - 0.94,
      z: cableZ,
      ry: Math.PI / 2,
      rz,
      colour: darkSteel,
      dispose: true,
    },
  )
  k.box(0.5, 0.84, 0.56, { y: hookY, z: cableZ, colour: bodyYellow })
  k.box(0.22, 0.34, 0.22, { y: hookY - 0.5, z: cableZ, colour: tyre })

  // Aviation warning beacon crowning the boom head.
  k.cyl(0.11, 0.24, 8, {
    x: tip.x,
    y: tip.y + 0.74,
    z: tip.z,
    colour: beaconRed,
  })

  return k.build()
}

export function recoveryCraneMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.66,
    metalness: 0.25,
    envMapIntensity: 0.9,
  })
}

/** Heavy trackside recovery crane positioned outside barrier openings. */
export const recoveryCrane = defineProp<CraneOptions>(models.recoveryCrane, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/recoveryCrane/' + detail,
  materialKey: 'env/recoveryCraneMat',
  build: recoveryCraneGeometry,
  surface: recoveryCraneMaterial,
})
