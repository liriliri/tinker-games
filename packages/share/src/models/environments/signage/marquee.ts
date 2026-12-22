import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { propDefinition } from '../../../lib/models/definition'
import models from './models'

export function marqueeGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.3)
  const width = 12
  const depth = 8
  const eaves = 2.65
  const ridge = 4.25
  const roofEdge = width / 2 + 0.22
  const canvas = 0xf1eee4
  const trim = 0x18515a
  const frame = 0x949b9e

  const roof = new THREE.Shape()
  roof.moveTo(-roofEdge, eaves)
  roof.lineTo(0, ridge)
  roof.lineTo(roofEdge, eaves)
  roof.lineTo(roofEdge, eaves + 0.06)
  roof.lineTo(0, ridge + 0.06)
  roof.lineTo(-roofEdge, eaves + 0.06)
  roof.closePath()
  k.add(
    new THREE.ExtrudeGeometry(roof, {
      depth: depth + 0.36,
      bevelEnabled: false,
    }),
    {
      z: -depth / 2 - 0.18,
      colour: canvas,
      dispose: true,
    },
  )

  const gable = new THREE.Shape()
  gable.moveTo(-width / 2, eaves + 0.055)
  gable.lineTo(0, ridge)
  gable.lineTo(width / 2, eaves + 0.055)
  gable.closePath()
  const endPanel = new THREE.ExtrudeGeometry(gable, {
    depth: 0.035,
    bevelEnabled: false,
  })
  for (const z of [-depth / 2, depth / 2]) {
    k.add(endPanel, { z: z - 0.0175, colour: canvas })
    k.box(width, 0.24, 0.06, { y: eaves - 0.065, z, colour: trim })
  }
  endPanel.dispose()

  for (const x of [-width / 2 + 0.1, width / 2 - 0.1]) {
    for (const z of [-depth / 2 + 0.1, 0, depth / 2 - 0.1]) {
      k.box(0.1, eaves, 0.1, { x, y: eaves / 2, z, colour: frame })
    }
    k.box(0.06, 0.24, depth - 0.06, { x, y: eaves - 0.065, colour: trim })
    // The hem meets the canvas at its edge so their faces cannot z-fight.
    k.box(0.055, 1, depth - 0.25, { x, y: 0.68, colour: canvas })
    k.box(0.055, 0.1, depth - 0.25, { x, y: 0.13, colour: trim })
  }
  k.box(width - 0.3, 2.4, 0.06, {
    y: 1.28,
    z: -depth / 2 + 0.13,
    colour: canvas,
  })

  for (const x of [-3.9, 3.9]) {
    k.box(2.2, 1.05, 0.65, { x, y: 0.56, z: 2.75, colour: trim })
    k.box(2.3, 0.06, 0.73, { x, y: 1.115, z: 2.75, colour: canvas })
    k.box(1.4, 0.22, 0.035, { x, y: 0.77, z: 3.085, colour: canvas })
  }
  return k.build()
}

export function marqueeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    envMapIntensity: 0.65,
  })
}

export const marquee = propDefinition(models.marquee, {
  geometryKey: 'env/marquee',
  materialKey: 'env/marqueeMat',
  build: marqueeGeometry,
  surface: marqueeMaterial,
})
