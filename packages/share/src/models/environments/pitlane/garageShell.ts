import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import { mapsToMaterial } from '../../../textures/share/surface'
import { GARAGE, GARAGE_INTERIOR_WIDTH } from './share/garage'

import models from './models'
import { propDefinition } from '../../share/definition'
import { concreteMaps } from '../../share/surfaces'

/** Pit garage shell — the bay structure with its door opening. */
export function garageShellGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.4)
  const pw = (GARAGE.width - GARAGE.openingWidth) / 2
  for (const sx of [-1, 1]) {
    k.box(pw, GARAGE.eaves, 0.55, {
      x: sx * (GARAGE.openingWidth / 2 + pw / 2),
      y: GARAGE.eaves / 2,
      z: -0.275,
      colour: 0xb7bdc3,
    })
  }
  k.box(GARAGE.openingWidth, GARAGE.eaves - GARAGE.openingHeight, 0.55, {
    y: GARAGE.openingHeight + (GARAGE.eaves - GARAGE.openingHeight) / 2,
    z: -0.275,
    colour: 0xaeb4ba,
  })
  k.box(
    GARAGE.openingWidth - 1.2,
    GARAGE.eaves - GARAGE.openingHeight - 1.05,
    0.14,
    {
      y: GARAGE.openingHeight + (GARAGE.eaves - GARAGE.openingHeight) / 2 + 0.1,
      z: -0.62,
      colour: 0x9298a0,
    },
  )
  k.box(GARAGE.width, 0.2, 0.68, {
    y: GARAGE.openingHeight + 0.86,
    z: -0.24,
    colour: 0xd4d9de,
  })
  for (const sx of [-1, 1]) {
    k.box(1.15, GARAGE.eaves, 0.34, {
      x: sx * (GARAGE.openingWidth / 2 + 0.58),
      y: GARAGE.eaves / 2,
      z: 0.17,
      colour: 0xe6eaee,
    })
    k.box(0.85, GARAGE.eaves, 0.3, {
      x: sx * (GARAGE.width / 2 - 0.43),
      y: GARAGE.eaves / 2,
      z: 0.15,
      colour: 0xdde2e7,
    })
    k.box(0.34, GARAGE.openingHeight, 0.62, {
      x: sx * (GARAGE.openingWidth / 2 + 0.17),
      y: GARAGE.openingHeight / 2,
      z: -0.31,
      colour: 0x8b9299,
    })
    k.box(0.32, GARAGE.eaves, GARAGE.depth, {
      x: sx * (GARAGE.width / 2 - 0.16),
      y: GARAGE.eaves / 2,
      z: -GARAGE.depth / 2,
      colour: 0xd2d7dc,
    })
  }
  k.box(GARAGE.width, 0.62, 0.72, { y: 0.31, z: -0.2, colour: 0x8f959b })
  k.box(GARAGE.width, 0.1, 0.74, { y: 0.64, z: -0.21, colour: 0x767c82 })
  k.box(GARAGE.width, 0.16, 0.62, {
    y: GARAGE.eaves - 0.1,
    z: -0.2,
    colour: 0x7e848a,
  })
  k.box(GARAGE.width, GARAGE.eaves, 0.35, {
    y: GARAGE.eaves / 2,
    z: -GARAGE.depth + 0.175,
    colour: 0xd6dae0,
  })
  k.box(GARAGE.openingWidth, 0.6, 0.55, {
    y: GARAGE.openingHeight + 0.3,
    z: -0.34,
    colour: 0x2b3036,
  })
  k.cyl(0.27, GARAGE.openingWidth - 0.3, 8, {
    y: GARAGE.openingHeight + 0.34,
    z: -0.72,
    rz: Math.PI / 2,
    colour: 0x5a6067,
  })
  k.box(GARAGE.width, 0.34, GARAGE.depth + 0.55, {
    y: GARAGE.eaves + 0.17,
    z: -GARAGE.depth / 2 + 0.27,
    colour: 0xccd2d8,
  })
  k.box(GARAGE.width, 0.2, 0.32, {
    y: GARAGE.eaves + 0.06,
    z: 0.3,
    colour: 0x969ca2,
  })
  k.box(GARAGE.width, 1.58, 0.26, {
    y: GARAGE.eaves + 0.79,
    z: 0.13,
    colour: 0xc4cad0,
  })
  const uz = -GARAGE.depth / 2 - 1.4,
    ud = GARAGE.depth - 4.2
  k.box(GARAGE.width, 3.0, ud, {
    y: GARAGE.eaves + 1.85,
    z: uz,
    colour: 0xdadfe4,
  })
  k.box(GARAGE.width - 1.0, 1.55, 0.22, {
    y: GARAGE.eaves + 2.05,
    z: uz + ud / 2 + 0.1,
    colour: 0x39444d,
  })
  k.box(GARAGE.width, 0.3, ud + 0.6, {
    y: GARAGE.eaves + 3.45,
    z: uz,
    colour: 0xc8ced4,
  })
  const gz = uz + ud / 2 + 0.16
  k.box(GARAGE.width - 1.0, 0.16, 0.3, {
    y: GARAGE.eaves + 2.82,
    z: gz,
    colour: 0xe2e6ea,
  }) // head
  k.box(GARAGE.width - 1.0, 0.2, 0.34, {
    y: GARAGE.eaves + 1.26,
    z: gz,
    colour: 0xd0d5da,
  }) // cill
  for (let i = 0; i < 12; i++) {
    const x = -(GARAGE.width - 1.2) / 2 + i * ((GARAGE.width - 1.2) / 11)
    k.box(0.13, 1.55, 0.3, {
      x,
      y: GARAGE.eaves + 2.05,
      z: gz,
      colour: 0xdbe0e5,
    })
  }
  k.box(GARAGE.width - 1.2, 0.09, 0.27, {
    y: GARAGE.eaves + 2.52,
    z: gz,
    colour: 0xb9c1c8,
  })
  k.box(GARAGE.width - 1.2, 0.34, 0.26, {
    y: GARAGE.eaves + 2.66,
    z: gz - 0.02,
    colour: 0x6d7d8c,
  })
  k.box(GARAGE.width, 0.1, 0.1, {
    y: GARAGE.eaves + 1.02,
    z: uz + ud / 2 + 1.5,
    colour: 0xc4cad0,
  })
  for (let i = 0; i < 8; i++) {
    k.box(0.09, 0.95, 0.09, {
      x: -GARAGE.width / 2 + 0.6 + i * ((GARAGE.width - 1.2) / 7),
      y: GARAGE.eaves + 0.55,
      z: uz + ud / 2 + 1.5,
      colour: 0xb0b7bd,
    })
  }
  return k.build()
}

export function garageMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.04,
    envMapIntensity: 0.95,
    emissive: 0xa8a294,
    emissiveIntensity: 0.185,
  })
}

/** Pit garage shell — the bay structure with its door opening. */
export const garageShell = propDefinition(models.garageShell, {
  geometryKey: 'env/garageShell',
  materialKey: 'env/garage',
  build: garageShellGeometry,
  surface: garageMaterial,
})
