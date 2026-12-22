import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { garageInterior as garageInteriorSheet } from '../../../textures/scenic/garageInterior'
import { mapsToMaterial } from '../../../lib/textures/surface'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import { concreteMaps } from '../../../lib/models/surfaces'
import models from './models'

/**
 * Standard pit-bay dimensions, metres. One bay of the pit building.
 */
export const GARAGE = {
  /** Bay pitch — the width of one bay. */
  width: 17.0,
  /** Bay depth. */
  depth: 15.0,
  /** Eaves height. */
  eaves: 7.4,
  /** Door opening width. */
  openingWidth: 11.6,
  /** Door opening height. */
  openingHeight: 4.7,
  /** Depth of the lit working bay. */
  bayDepth: 7.2,
} as const

/** Interior width — the opening plus a little slack on each side. */
export const GARAGE_INTERIOR_WIDTH = GARAGE.openingWidth + 1.0

/** Pit garage shell — the bay structure with its door opening. */
export function garageShellGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.4)
  // Leave a narrow joint between neighbouring garage shells.
  const width = GARAGE.width - 0.08
  const pw = (width - GARAGE.openingWidth) / 2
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
  k.box(width - 0.04, 0.2, 0.68, {
    y: GARAGE.openingHeight + 0.86,
    z: -0.24,
    colour: 0xd4d9de,
  })
  for (const sx of [-1, 1]) {
    k.box(1.15, GARAGE.eaves - 0.04, 0.34, {
      x: sx * (GARAGE.openingWidth / 2 + 0.58),
      y: (GARAGE.eaves - 0.04) / 2,
      z: 0.17,
      colour: 0xe6eaee,
    })
    k.box(0.85, GARAGE.eaves - 0.04, 0.3, {
      x: sx * (width / 2 - 0.43),
      y: (GARAGE.eaves - 0.04) / 2,
      z: 0.15,
      colour: 0xdde2e7,
    })
    k.box(0.34, GARAGE.openingHeight, 0.62, {
      x: sx * (GARAGE.openingWidth / 2 + 0.12),
      y: GARAGE.openingHeight / 2,
      z: -0.33,
      colour: 0x8b9299,
    })
    k.box(0.32, GARAGE.eaves, GARAGE.depth - 0.9, {
      x: sx * (width / 2 - 0.16),
      y: GARAGE.eaves / 2,
      z: -GARAGE.depth / 2 - 0.1,
      colour: 0xd2d7dc,
    })
    const x = sx * (GARAGE.openingWidth / 2 + pw / 2)
    k.box(pw - 0.04, 0.62, 0.74, { x, y: 0.31, z: -0.18, colour: 0x8f959b })
    k.box(pw - 0.04, 0.1, 0.76, { x, y: 0.67, z: -0.18, colour: 0x767c82 })
  }
  k.box(width - 0.04, 0.16, 0.62, {
    y: GARAGE.eaves - 0.1,
    z: -0.2,
    colour: 0x7e848a,
  })
  k.box(width, GARAGE.eaves, 0.35, {
    y: GARAGE.eaves / 2,
    z: -GARAGE.depth + 0.175,
    colour: 0xd6dae0,
  })
  k.box(GARAGE.openingWidth - 0.04, 0.6, 0.55, {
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
  k.box(width, 0.34, GARAGE.depth + 0.55, {
    y: GARAGE.eaves + 0.17,
    z: -GARAGE.depth / 2 + 0.27,
    colour: 0xccd2d8,
  })
  k.box(width - 0.04, 0.2, 0.32, {
    y: GARAGE.eaves + 0.06,
    z: 0.3,
    colour: 0x969ca2,
  })
  k.box(width - 0.06, 1.58, 0.26, {
    y: GARAGE.eaves + 0.79,
    z: 0.13,
    colour: 0xc4cad0,
  })
  const uz = -GARAGE.depth / 2 - 1.4,
    ud = GARAGE.depth - 4.2
  k.box(width, 3.0, ud, {
    y: GARAGE.eaves + 1.85,
    z: uz,
    colour: 0xdadfe4,
  })
  k.box(width - 1.0, 1.55, 0.22, {
    y: GARAGE.eaves + 2.05,
    z: uz + ud / 2 + 0.1,
    colour: 0x39444d,
  })
  k.box(width, 0.3, ud + 0.6, {
    y: GARAGE.eaves + 3.5,
    z: uz,
    colour: 0xc8ced4,
  })
  const gz = uz + ud / 2 + 0.16
  k.box(width - 1.0, 0.16, 0.3, {
    y: GARAGE.eaves + 2.82,
    z: gz,
    colour: 0xe2e6ea,
  }) // head
  k.box(width - 1.0, 0.2, 0.34, {
    y: GARAGE.eaves + 1.26,
    z: gz,
    colour: 0xd0d5da,
  }) // cill
  for (let i = 0; i < 12; i++) {
    const x = -(width - 1.2) / 2 + i * ((width - 1.2) / 11)
    k.box(0.13, 1.38, 0.3, {
      x,
      y: GARAGE.eaves + 2.05,
      z: gz,
      colour: 0xdbe0e5,
    })
  }
  k.box(width - 1.2, 0.09, 0.27, {
    y: GARAGE.eaves + 2.52,
    z: gz,
    colour: 0xb9c1c8,
  })
  k.box(width - 1.2, 0.34, 0.26, {
    y: GARAGE.eaves + 2.66,
    z: gz - 0.02,
    colour: 0x6d7d8c,
  })
  k.box(width, 0.1, 0.1, {
    y: GARAGE.eaves + 1.02,
    z: uz + ud / 2 + 1.5,
    colour: 0xc4cad0,
  })
  for (let i = 0; i < 8; i++) {
    k.box(0.09, 0.95, 0.09, {
      x: -width / 2 + 0.6 + i * ((width - 1.2) / 7),
      y: GARAGE.eaves + 0.55,
      z: uz + ud / 2 + 1.5,
      colour: 0xb0b7bd,
    })
  }
  return k.build()
}

export function garageMaterial(): THREE.MeshStandardMaterial {
  const concrete = concreteMaps()
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concrete),
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.74,
    metalness: 0.04,
    envMapIntensity: 0.95,
    // The façade is mostly shaded, so the apron bounce also needs surface detail.
    emissiveMap: concrete.map,
    emissive: 0xa8a294,
    emissiveIntensity: 0.46,
  })
}

/** Pit garage interior — the lit working bay. */
export function garageInteriorGeometry(): THREE.BufferGeometry {
  const k = new Kit(1)
  const zc = -(GARAGE.bayDepth / 2 + 0.55)
  const H: [number, number] = [0.5, 0.5]
  k.box(GARAGE_INTERIOR_WIDTH, 0.16, GARAGE.bayDepth, {
    y: 0.08,
    z: zc,
    uv: H,
    uvo: [0, 0],
  }) // floor
  k.box(GARAGE_INTERIOR_WIDTH, 0.3, GARAGE.bayDepth, {
    y: GARAGE.openingHeight + 0.15,
    z: zc,
    uv: H,
    uvo: [0.5, 0],
  }) // ceiling
  k.box(GARAGE_INTERIOR_WIDTH, GARAGE.openingHeight, 0.34, {
    y: GARAGE.openingHeight / 2,
    z: -(GARAGE.bayDepth + 0.55),
    uv: H,
    uvo: [0, 0.5],
  })
  for (const sx of [-1, 1]) {
    k.box(0.3, GARAGE.openingHeight, GARAGE.bayDepth, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 + 0.15),
      y: GARAGE.openingHeight / 2,
      z: zc,
      uv: H,
      uvo: [0.5, 0.5],
    })
  }
  return k.build()
}

export function garageInteriorMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: assets.texture('env/garageInteriorSheet', garageInteriorSheet.create),
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: 0.5,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`,
    )
  }
  m.customProgramCacheKey = () => 'apex-garage-interior-fill'
  return m
}

/** Pit garage fitout — the equipment a team carries into the bay. */
export function garageFitoutGeometry(): THREE.BufferGeometry {
  const k = new Kit(0.7)
  k.box(GARAGE_INTERIOR_WIDTH - 0.4, 0.16, 0.3, {
    y: GARAGE.openingHeight - 0.55,
    z: -2.6,
    colour: 0xaeb4ba,
  })
  k.box(GARAGE_INTERIOR_WIDTH - 0.4, 0.16, 0.3, {
    y: GARAGE.openingHeight - 0.55,
    z: -5.2,
    colour: 0xaeb4ba,
  })
  for (const sx of [-1, 1])
    k.box(0.16, 0.9, 0.16, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 0.6),
      y: GARAGE.openingHeight - 1.0,
      z: -3.9,
      colour: 0x9ba1a7,
    })
  // Strip lights: the only genuinely bright thing in the room, and what
  for (const z of [-1.9, -4.4, -6.9])
    k.box(GARAGE_INTERIOR_WIDTH - 2.2, 0.1, 0.26, {
      y: GARAGE.openingHeight - 0.16,
      z,
      colour: 0xffffff,
      mask: 1,
    })
  k.box(GARAGE_INTERIOR_WIDTH - 2.6, 0.1, 0.7, {
    y: 0.92,
    z: -GARAGE.bayDepth - 0.05,
    colour: 0xc2c8ce,
  })
  for (const sx of [-1, 0, 1])
    k.box(0.1, 0.9, 0.1, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 1.7),
      y: 0.45,
      z: -GARAGE.bayDepth + 0.15,
      colour: 0x8f959b,
    })
  k.box(1.05, 1.55, 0.62, {
    x: -GARAGE_INTERIOR_WIDTH / 2 + 0.9,
    y: 0.78,
    z: -5.9,
    colour: 0x5b626a,
  })
  k.box(1.05, 1.55, 0.62, {
    x: GARAGE_INTERIOR_WIDTH / 2 - 0.9,
    y: 0.78,
    z: -5.9,
    colour: 0x5b626a,
  })
  k.box(0.85, 0.95, 0.55, {
    x: GARAGE_INTERIOR_WIDTH / 2 - 1.1,
    y: 0.48,
    z: -2.3,
    colour: 0x6e757c,
  })
  for (let t = 0; t < 5; t++) {
    for (let u = 0; u < 4; u++) {
      k.cyl(0.35, 0.25, 10, {
        x: -GARAGE_INTERIOR_WIDTH / 2 + 0.55,
        y: 0.14 + u * 0.26,
        z: -2.2 - t * 0.78,
        colour: 0x4b4d50,
      })
    }
  }
  k.box(1.75, 0.42, 4.4, { y: 0.34, z: -4.2, colour: 0xbcc2c8 })
  k.box(1.05, 0.36, 2.2, { y: 0.68, z: -4.0, colour: 0xc8ced4 })
  k.box(1.55, 0.14, 0.7, { y: 0.24, z: -1.9, colour: 0xa8aeb4 })
  k.box(1.78, 0.09, 0.55, { y: 0.5, z: -4.2, colour: 0x8a9098 }) // seam over the sidepod
  for (const sx of [-1, 1]) {
    for (const z of [-2.9, -5.5])
      k.cyl(0.34, 0.34, 8, {
        x: sx * 0.78,
        y: 0.34,
        z,
        rz: Math.PI / 2,
        colour: 0x35383c,
      })
  }
  return k.build()
}

export function garageFitoutMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xf2f4f6,
    vertexColors: true,
    roughness: 0.8,
    metalness: 0.15,
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
    envMapIntensity: 0.4,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aMask;\nvarying float vApexLamp;',
      )
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvApexLamp = aMask;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vApexLamp;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  * ( 1.0 + 3.0 * vApexLamp )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`,
      )
  }
  m.customProgramCacheKey = () => 'apex-garage-fitout-fill'
  return m
}

function createGarageParts<T extends THREE.Mesh>(
  createMesh: (geometry: THREE.BufferGeometry, material: THREE.Material) => T,
): T[] {
  const shell = createMesh(
    assets.geometry('env/garageShell', garageShellGeometry),
    assets.material('env/garage', garageMaterial),
  )
  shell.name = 'Garages'
  shell.castShadow = shell.receiveShadow = true

  const interior = createMesh(
    assets.geometry('env/garageInterior', garageInteriorGeometry),
    assets.material('env/garageInteriorMat', garageInteriorMaterial),
  )
  interior.name = 'GarageInteriors'
  interior.receiveShadow = true

  const fitout = createMesh(
    assets.geometry('env/garageFitout', garageFitoutGeometry),
    assets.material('env/garageFitout', garageFitoutMaterial),
  )
  fitout.name = 'GarageFitout'
  fitout.receiveShadow = true

  return [shell, interior, fitout]
}

export function createGarageInstances(
  transforms: readonly THREE.Matrix4[],
): THREE.InstancedMesh[] {
  return createGarageParts((geometry, material) => {
    const mesh = new THREE.InstancedMesh(geometry, material, transforms.length)
    transforms.forEach((transform, index) => mesh.setMatrixAt(index, transform))
    mesh.instanceMatrix.needsUpdate = true
    return mesh
  })
}

export const garage = defineModel({
  ...models.garage,
  create() {
    const content = new THREE.Group()
    content.add(
      ...createGarageParts(
        (geometry, material) => new THREE.Mesh(geometry, material),
      ),
    )
    return createInstance(content, { origin: 'ground', owned: () => [] })
  },
})
