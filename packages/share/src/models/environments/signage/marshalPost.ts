import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import { mapsToMaterial } from '../../../textures/share/surface'

import models from './models'
import { propDefinition } from '../../share/definition'
import { concreteMaps } from '../../share/surfaces'

/** Marshal post — the cabin-side post with a flag board. */
export function marshalPostGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const W = 3.4,
    D = 2.6,
    H = 2.42
  k.box(W, H, 0.22, { y: H / 2, z: -D + 0.11, colour: 0xdfe2e5 }) // back
  for (const sx of [-1, 1])
    k.box(0.22, H, D, {
      x: sx * (W / 2 - 0.11),
      y: H / 2,
      z: -D / 2,
      colour: 0xd8dbde,
    })
  k.box(W, 1.02, 0.22, { y: 0.51, z: -0.11, colour: 0xe4e7ea })
  k.box(W, 0.5, 0.22, { y: H - 0.25, z: -0.11, colour: 0xe4e7ea })
  k.box(0.66, 0.9, 0.22, {
    x: -W / 2 + 0.33,
    y: 1.47,
    z: -0.11,
    colour: 0xe0e3e6,
  })
  k.box(1.94, 0.9, 0.06, { x: 0.38, y: 1.47, z: -0.2, colour: 0x2c3238 })
  k.box(1.98, 0.06, 0.1, { x: 0.38, y: 1.02, z: -0.16, colour: 0xb4b9be })
  k.box(1.98, 0.06, 0.1, { x: 0.38, y: 1.92, z: -0.16, colour: 0xb4b9be })
  k.box(0.06, 0.9, 0.1, { x: 1.36, y: 1.47, z: -0.16, colour: 0xb4b9be })
  k.box(0.76, 1.94, 0.07, {
    x: -W / 2 + 0.55,
    y: 0.97,
    z: -0.02,
    colour: 0x4e565e,
  })
  k.box(0.1, 0.05, 0.05, {
    x: -W / 2 + 0.22,
    y: 1.0,
    z: 0.04,
    colour: 0xc0c5ca,
  })
  for (const sx of [-1, 1]) {
    k.box(W / 2 + 0.1, 0.1, D + 0.6, {
      x: sx * (W / 4 + 0.05),
      y: H + 0.3,
      z: -D / 2 + 0.05,
      rz: sx * 0.2,
      colour: sx > 0 ? 0xc8ccd1 : 0xb3b8bd,
    })
    for (let r = 0; r < 6; r++) {
      k.box(0.075, 0.075, D + 0.6, {
        x: sx * (0.16 + r * 0.28),
        y: H + 0.33 - Math.abs(0.16 + r * 0.28) * 0.2,
        z: -D / 2 + 0.05,
        colour: sx > 0 ? 0xd2d6da : 0xa9aeb3,
      })
    }
  }
  k.box(0.2, 0.16, D + 0.66, {
    y: H + 0.4,
    z: -D / 2 + 0.05,
    colour: 0xdadee2,
  })
  k.box(W + 0.24, 0.16, 0.14, { y: H + 0.2, z: 0.28, colour: 0x9ba1a7 }) // fascia/gutter
  k.box(0.09, H, 0.09, {
    x: -W / 2 - 0.02,
    y: H / 2,
    z: 0.2,
    colour: 0x9ba1a7,
  }) // downpipe
  k.box(0.62, 0.34, 0.05, {
    x: W / 2 - 0.45,
    y: 2.16,
    z: 0.02,
    colour: 0xf2c400,
  })
  for (const sx of [0, 1])
    k.cyl(0.09, 0.44, 7, {
      x: W / 2 - 0.3 - sx * 0.24,
      y: 0.22,
      z: 0.34,
      colour: 0xa8291f,
    })
  k.box(3.3, 0.1, 0.1, { y: 1.05, z: 0.62, colour: 0xd0d4d8 })
  k.box(3.3, 0.08, 0.08, { y: 0.6, z: 0.62, colour: 0xc6cacf })
  for (const sx of [-1, 1])
    k.box(0.11, 1.1, 0.11, {
      x: sx * 1.6,
      y: 0.55,
      z: 0.62,
      colour: 0xd0d4d8,
    })
  k.cyl(0.055, 3.9, 7, { x: 1.82, y: 1.95, z: 0.3, colour: 0xa9aeb3 })
  k.box(0.1, 0.1, 0.1, { x: 1.82, y: 3.9, z: 0.3, colour: 0x8d9298 })
  return k.build()
}

export function marshalPostMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0,
    envMapIntensity: 0.85,
  })
}

/** Marshal post — the cabin-side post with a flag board. */
export const marshalPost = propDefinition(models.marshalPost, {
  geometryKey: 'env/marshal',
  materialKey: 'env/marshalMat',
  build: marshalPostGeometry,
  surface: marshalPostMaterial,
})
