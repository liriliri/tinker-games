import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'
import { assets } from '../../../lib/models/assets'
import { railMaps } from '../../../lib/models/surfaces'
import { createInstance, defineModel } from '../../defineModel'
import models from './models'

const DEFAULT_SPAN = 34
const DEFAULT_CLEARANCE = 8.4

export const bridgeFooting = { width: 2.0, depth: 3.4 }

export function bridgeFootingX(span: number, side: number): number {
  return side * (span / 2)
}

function addStrut(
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

/**
 * Over-track sponsor box-girder bridge inspired by f1-rain-race:
 * concrete piers, braced twin-column steel legs, knee struts, end caps with
 * obstruction beacons, main girder deck, trim rails, and soffit light strips.
 */
export function sponsorBridgeGeometry(
  span = DEFAULT_SPAN,
  clearance = DEFAULT_CLEARANCE,
  footingY?: (x: number) => number,
): THREE.BufferGeometry {
  const k = new Kit(0.35)
  const concrete = 0x8e9398
  const steel = 0xa9b0b6
  const dark = 0x2f373e
  const trim = 0xd6d9dc
  const beaconRed = 0xd92c24
  const lightStrip = 0xe9f2f4
  const halfSpan = span / 2

  for (const side of [-1, 1]) {
    const x = bridgeFootingX(span, side)
    const bottom = footingY?.(x) ?? 0
    const legH = clearance - bottom

    // Concrete plinth pier embedded below grade.
    k.box(bridgeFooting.width, 0.9, bridgeFooting.depth, {
      x,
      y: bottom + 0.45,
      colour: concrete,
    })

    // Twin upright steel columns.
    for (const z of [-1, 1]) {
      k.box(0.32, legH, 0.32, { x, y: bottom + legH / 2, z, colour: steel })
    }

    // Diagonal cross-bracing between the columns.
    const bays = 5
    for (let i = 0; i < bays; i++) {
      const y0 = bottom + 0.9 + ((legH - 0.9) * i) / bays
      const y1 = bottom + 0.9 + ((legH - 0.9) * (i + 1)) / bays
      const z0 = i % 2 ? 1 : -1
      const z1 = -z0
      addStrut(
        k,
        new THREE.Vector3(x, y0, z0),
        new THREE.Vector3(x, y1, z1),
        0.09,
        dark,
      )
    }

    // Haunched diagonal knee brace into the main girder.
    addStrut(
      k,
      new THREE.Vector3(x, clearance - 3.6, 0),
      new THREE.Vector3(x - side * 3.4, clearance - 0.72, 0),
      0.2,
      steel,
    )

    // Top housing cap and aviation obstruction beacon.
    k.box(0.84, 0.86, 1.82, { x, y: clearance + 1.55, colour: trim })
    k.cyl(0.08, 0.22, 8, { x, y: clearance + 2.09, colour: beaconRed })
  }

  // Main spanning box girder and dark recessed fascia band.
  k.box(span + 1.0, 2.52, 2.42, { y: clearance, colour: steel })
  k.box(span + 0.84, 2.34, 2.64, { y: clearance - 0.16, colour: dark })

  // Upper and lower coping rails on both approaches.
  for (const dz of [-1, 1]) {
    k.box(span + 0.86, 0.16, 0.26, {
      y: clearance + 1.2,
      z: dz * 1.32,
      colour: trim,
    })
    k.box(span + 0.86, 0.16, 0.26, {
      y: clearance - 1.2,
      z: dz * 1.32,
      colour: trim,
    })
    k.box(span + 0.66, 0.28, 0.22, {
      y: clearance - 1.44,
      z: dz * 1.11,
      colour: steel,
    })
  }

  // Recessed soffit downlight strips beneath the bridge deck.
  const count = Math.max(4, Math.floor((span - 4) / 3.2))
  for (let i = 0; i < count; i++) {
    const x = -halfSpan + 3.2 + (i * (span - 6.4)) / Math.max(1, count - 1)
    k.box(2.1, 0.08, 0.36, { y: clearance - 1.32, x, colour: lightStrip })
  }

  return k.build()
}

export function sponsorBridgeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.55,
    envMapIntensity: 0.95,
  })
}

export const sponsorBridge = defineModel({
  ...models.sponsorBridge,
  parameters: {
    span: {
      label: 'Span (m)',
      initial: DEFAULT_SPAN,
      min: 18,
      max: 60,
      step: 0.5,
    },
    clearance: {
      label: 'Clearance (m)',
      initial: DEFAULT_CLEARANCE,
      min: 6,
      max: 14,
      step: 0.2,
    },
  },
  create({
    span = DEFAULT_SPAN,
    clearance = DEFAULT_CLEARANCE,
    footingY,
  }: {
    span?: number
    clearance?: number
    footingY?: (x: number) => number
  } = {}) {
    const shared = !footingY && span === DEFAULT_SPAN && clearance === DEFAULT_CLEARANCE
    const geometry = shared
      ? assets.geometry(`env/sponsorBridge-${span}`, () =>
          sponsorBridgeGeometry(span, clearance),
        )
      : sponsorBridgeGeometry(span, clearance, footingY)
    const mesh = new THREE.Mesh(
      geometry,
      assets.material('env/sponsorBridgeMat', sponsorBridgeMaterial),
    )
    mesh.castShadow = mesh.receiveShadow = true
    return createInstance(mesh, {
      origin: 'native',
      owned: () => (shared ? [] : [geometry]),
    })
  },
})
