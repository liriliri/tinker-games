import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { towerMaterial } from './share/materials'

/** Broadcast camera scaffold — galvanised tube, dark deck, open guard rail. */
export function timingTowerGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const H = 11
  const deckThickness = 0.1
  const deckBottom = H - deckThickness / 2
  const TUBE = 0x7c8288,
    DECK = 0x2e3237,
    RAIL = 0x6d7379
  for (const [dx, dz] of [
    [-0.9, -0.9],
    [0.9, -0.9],
    [-0.9, 0.9],
    [0.9, 0.9],
  ]) {
    k.box(0.16, deckBottom, 0.16, {
      x: dx,
      y: deckBottom / 2,
      z: dz,
      colour: TUBE,
    })
    k.box(0.52, 0.22, 0.52, { x: dx, y: 0.11, z: dz, colour: 0x8d8d87 })
  }
  for (let i = 1; i * 1.5 < deckBottom; i++) {
    const y = i * 1.5
    k.box(1.95, 0.09, 0.09, { y, z: -0.9, colour: TUBE })
    k.box(1.95, 0.09, 0.09, { y, z: 0.9, colour: TUBE })
    k.box(0.09, 0.09, 1.95, { y, x: -0.9, colour: TUBE })
    k.box(0.09, 0.09, 1.95, { y, x: 0.9, colour: TUBE })
    // The last bay is shorter, and the brace corners must clear the deck.
    const rise = Math.min(1.5, deckBottom - y - 0.04)
    const braceY = y + rise / 2
    const length = Math.hypot(1.8, rise)
    const angle = Math.atan2(1.8, rise) * (i % 2 ? 1 : -1)
    k.box(0.075, length, 0.075, {
      y: braceY,
      z: -0.9,
      rz: angle,
      colour: TUBE,
    })
    k.box(0.075, length, 0.075, {
      y: braceY,
      z: 0.9,
      rz: -angle,
      colour: TUBE,
    })
    k.box(0.075, length, 0.075, {
      y: braceY,
      x: -0.9,
      rx: angle,
      colour: TUBE,
    })
    k.box(0.075, length, 0.075, {
      y: braceY,
      x: 0.9,
      rx: -angle,
      colour: TUBE,
    })
  }
  k.box(2.9, deckThickness, 2.9, { y: H, colour: DECK })
  k.box(2.9, 0.22, 0.06, { y: H + 0.14, z: 1.42, colour: 0x3d4147 })
  k.box(2.9, 0.22, 0.06, { y: H + 0.14, z: -1.42, colour: 0x3d4147 })
  for (const zz of [-1.42, 1.42]) {
    k.box(2.9, 0.07, 0.07, { y: H + 1.05, z: zz, colour: RAIL })
    k.box(2.9, 0.07, 0.07, { y: H + 0.55, z: zz, colour: RAIL })
  }
  for (const xx of [-1.42, 1.42]) {
    k.box(0.07, 0.07, 2.9, { y: H + 1.05, x: xx, colour: RAIL })
    k.box(0.07, 0.07, 2.9, { y: H + 0.55, x: xx, colour: RAIL })
  }
  for (const [dx, dz] of [
    [-1.42, -1.42],
    [1.42, -1.42],
    [-1.42, 1.42],
    [1.42, 1.42],
  ]) {
    k.box(0.08, 1.12, 0.08, { x: dx, y: H + 0.56, z: dz, colour: RAIL })
  }
  for (const [dx, dz] of [
    [-1.2, -1.2],
    [1.2, -1.2],
    [-1.2, 1.2],
    [1.2, 1.2],
  ]) {
    k.box(0.07, 1.25, 0.07, { x: dx, y: H + 1.7, z: dz, colour: 0x33373c })
  }
  k.box(3.05, 0.07, 3.05, { y: H + 2.36, colour: 0x1d1f22 })
  k.box(0.52, 0.4, 1.0, { y: H + 1.3, z: -0.55, colour: 0x22252a })
  k.box(0.6, 0.1, 0.66, { y: H + 1.53, z: -0.62, colour: 0x191b1e })
  k.cyl(0.135, 0.62, 12, {
    y: H + 1.28,
    z: -1.28,
    rx: Math.PI / 2,
    colour: 0x101215,
  })
  k.cyl(0.155, 0.06, 12, {
    y: H + 1.28,
    z: -1.6,
    rx: Math.PI / 2,
    colour: 0x2b3d4a,
  })
  k.box(0.11, 1.12, 0.11, { y: H + 0.56, z: -0.55, colour: 0x3a3e43 })
  k.box(0.34, 0.06, 0.34, { y: H + 0.62, z: 0.55, colour: 0x2a2d31 })
  k.box(0.05, 0.55, 0.05, { y: H + 0.33, z: 0.55, colour: 0x2a2d31 })
  return k.build()
}

/** Broadcast camera scaffold — galvanised tube, dark deck, open guard rail. */
export const timingTower = propDefinition(models.timingTower, {
  geometryKey: 'env/tvtower',
  materialKey: 'env/towerMat',
  build: timingTowerGeometry,
  surface: towerMaterial,
})
