import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'

function tyreStackGeometry(compact = false): THREE.BufferGeometry {
  const k = new Kit(1.2)
  if (compact) {
    return k.cyl(0.365, 1, 8, { y: 0.5, colour: 0x242428 }).build()
  }
  for (let i = 0; i < 4; i++) {
    k.cyl(0.365, 0.155, 12, {
      y: 0.09 + i * 0.25,
      colour: i % 2 ? 0x2c2c2e : 0x232326,
    })
    k.cyl(0.315, 0.105, 12, { y: 0.215 + i * 0.25, colour: 0x18191c })
  }
  return k.build()
}

function detailedTyreStackGeometry(
  style: 'plain' | 'painted' | 'unpainted-tyres' | 'painted-tyre',
): THREE.BufferGeometry {
  // Trace the bottom sidewall, grooved tread, top sidewall and inner bead.
  const profile = [
    [0.222, -0.095],
    [0.226, -0.116],
    [0.251, -0.124],
    [0.287, -0.122],
    [0.326, -0.11],
    [0.353, -0.09],
    [0.365, -0.058],
    [0.366, -0.039],
    [0.361, -0.035],
    [0.361, -0.027],
    [0.367, -0.023],
    [0.367, 0.023],
    [0.361, 0.027],
    [0.361, 0.035],
    [0.366, 0.039],
    [0.365, 0.058],
    [0.353, 0.09],
    [0.326, 0.11],
    [0.287, 0.122],
    [0.251, 0.124],
    [0.226, 0.116],
    [0.222, 0.095],
    [0.236, 0.069],
    [0.24, 0],
    [0.236, -0.069],
    [0.222, -0.095],
  ].map(([radius, height]) => new THREE.Vector2(radius, height))
  const tyre = new THREE.LatheGeometry(profile, 48)
  const kit = new Kit(1.2)
  for (let i = 0; i < 4; i++) {
    if (style === 'unpainted-tyres' && i === 2) continue
    if (style === 'painted-tyre' && i !== 2) continue
    kit.add(tyre, {
      y: 0.125 + i * 0.25,
      colour:
        style === 'painted-tyre'
          ? 0xffffff
          : style === 'painted' && i === 2
            ? 0xd9dad5
            : i % 2
              ? 0x303034
              : 0x252529,
    })
  }
  tyre.dispose()
  return kit.build()
}

function tyreWallMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.0,
    envMapIntensity: 0.55,
  })
}

function tyreBeltGeometry(): THREE.BufferGeometry {
  return new Kit(0.5)
    .box(0.84, 1.1, 0.06, { y: 0.56, z: -0.4, colour: 0xf2f3f0 })
    .build()
}

function tyreBeltMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.7,
    metalness: 0.0,
    envMapIntensity: 0.8,
  })
}

function tyreBandGeometry(): THREE.BufferGeometry {
  return new Kit(1.0)
    .cyl(0.378, 0.145, 12, { y: 0.585, colour: 0xffffff })
    .build()
}

function tyreBandMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
    envMapIntensity: 0.55,
  })
}

type TyreStackVariant = 'plain' | 'belt' | 'band'

interface TyreStackOptions {
  variant?: TyreStackVariant
  detail?: 'high' | 'low'
}

const parts = {
  plain: [
    'env/tyrestack',
    'env/tyrewall',
    () => tyreStackGeometry(),
    tyreWallMaterial,
  ],
  detailed: [
    'env/tyrestack/high',
    'env/tyrewall',
    () => detailedTyreStackGeometry('plain'),
    tyreWallMaterial,
  ],
  detailedBand: [
    'env/tyrestack/high/band',
    'env/tyrewall',
    () => detailedTyreStackGeometry('painted'),
    tyreWallMaterial,
  ],
  detailedUnpaintedTyres: [
    'env/tyrestack/high/unpainted-tyres',
    'env/tyrewall',
    () => detailedTyreStackGeometry('unpainted-tyres'),
    tyreWallMaterial,
  ],
  detailedPaintedTyre: [
    'env/tyrestack/high/painted-tyre',
    'env/tyrebandMat',
    () => detailedTyreStackGeometry('painted-tyre'),
    tyreBandMaterial,
  ],
  compact: [
    'env/tyrestack/compact',
    'env/tyrewall',
    () => tyreStackGeometry(true),
    tyreWallMaterial,
  ],
  belt: ['env/tyrebelt', 'env/tyrebeltMat', tyreBeltGeometry, tyreBeltMaterial],
  band: ['env/tyreband', 'env/tyrebandMat', tyreBandGeometry, tyreBandMaterial],
} as const

/** Shared part resources for previews and independently instanced track props. */
export function tyreStackPart(part: keyof typeof parts) {
  const [geometryKey, materialKey, build, surface] = parts[part]
  return {
    geometry: assets.geometry(geometryKey, build),
    material: assets.material(materialKey, surface),
  }
}

export const tyreStack = defineModel({
  ...models.tyreStack,
  parameters: {
    variant: {
      label: 'Variant',
      initial: 'Plain',
      choices: { Plain: 'plain', Belt: 'belt', Band: 'band' },
    },
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  create({ variant = 'plain', detail = 'high' }: TyreStackOptions = {}) {
    const stack = new THREE.Group()
    const stackParts: (keyof typeof parts)[] = []
    if (detail === 'high') {
      stackParts.push(variant === 'band' ? 'detailedBand' : 'detailed')
    } else {
      stackParts.push('plain')
      if (variant === 'band') stackParts.push('band')
    }
    if (variant === 'belt') stackParts.push('belt')

    for (const part of stackParts) {
      const { geometry, material } = tyreStackPart(part)
      const mesh = new THREE.Mesh(geometry, material)
      // Separate the band cap from the third tyre’s bottom face.
      if (part === 'band') mesh.position.y = -0.005
      mesh.castShadow = true
      mesh.receiveShadow = true
      stack.add(mesh)
    }
    return createInstance(stack, { origin: 'ground', owned: () => [] })
  },
})
