import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import { mapsToMaterial } from '../../../textures/share/surface'

import models from './models'
import { propDefinition } from '../../share/definition'
import { railMaps } from '../../share/surfaces'

export function startGantryGeometry(span: number): THREE.BufferGeometry {
  const k = new Kit(0.35)
  const legH = 9.8
  for (const dy of [-0.55, 0.55]) {
    for (const dz of [-0.5, 0.5]) k.box(span, 0.2, 0.2, { y: legH + dy, z: dz })
  }
  const bays = 22
  for (let i = 0; i <= bays; i++) {
    const x = -span / 2 + (i * span) / bays
    k.box(0.13, 1.35, 0.13, {
      x,
      y: legH,
      z: -0.5,
      rz: 0.55 * (i % 2 ? 1 : -1),
    })
    k.box(0.13, 1.35, 0.13, {
      x,
      y: legH,
      z: 0.5,
      rz: 0.55 * (i % 2 ? -1 : 1),
    })
    if (i % 2 === 0) k.box(0.13, 0.13, 1.2, { x, y: legH + 0.55 })
  }
  for (const side of [-1, 1]) {
    const lx = side * (span / 2 - 0.6)
    for (const dz of [-0.55, 0.55]) {
      k.box(0.26, legH, 0.26, { x: lx, y: legH / 2, z: dz })
      k.box(0.26, legH, 0.26, { x: lx - side * 1.15, y: legH / 2, z: dz })
    }
    for (let i = 0; i < 7; i++) {
      k.box(1.55, 0.12, 0.12, {
        x: lx - side * 0.58,
        y: 0.9 + i * 1.35,
        z: -0.55,
      })
      k.box(1.55, 0.12, 0.12, {
        x: lx - side * 0.58,
        y: 0.9 + i * 1.35,
        z: 0.55,
      })
      k.box(0.12, 1.75, 0.12, {
        x: lx - side * 0.58,
        y: 1.5 + i * 1.35,
        z: -0.55,
        rz: 0.7 * (i % 2 ? 1 : -1),
      })
    }
    k.box(2.0, 0.4, 1.7, { x: lx - side * 0.58, y: 0.2, colour: 0xd0d4d8 })
  }
  return k.build()
}

export function startGantryMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xd2d6da,
    roughness: 0.8,
    metalness: 0.85,
    envMapIntensity: 1.2,
  })
}

/** Clear span of the start gantry when the caller does not size it. */
export const DEFAULT_GANTRY_SPAN = 37.2

/** Options for the start gantry. */
export interface GantryOptions {
  /** Clear span across the track, metres. */
  span?: number
}

/** Start-line gantry. The clear span is the only dimension that varies with the circuit, so it is an option rather than a separate model. */
export const startGantry = propDefinition<GantryOptions>(models.startGantry, {
  parameters: {
    span: {
      label: 'Clear span (m)',
      initial: DEFAULT_GANTRY_SPAN,
      min: 5,
      max: 60,
      step: 0.1,
    },
  },
  geometryKey: (o) =>
    (o.span ?? DEFAULT_GANTRY_SPAN) === DEFAULT_GANTRY_SPAN
      ? `env/gantry-${DEFAULT_GANTRY_SPAN}`
      : undefined,
  materialKey: 'env/gantryMat',
  build: (o) => startGantryGeometry(o.span ?? DEFAULT_GANTRY_SPAN),
  surface: startGantryMaterial,
})
