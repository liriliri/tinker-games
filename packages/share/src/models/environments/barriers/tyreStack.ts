import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import { Kit } from '../../../lib/models/kit'

import models from './models'
import { createInstance, defineModel } from '../../defineModel'

const DEFAULT_TYRE_COUNT = 4
const TYRE_STEP = 0.25

function tyreStackGeometry(
  compact = false,
  count = DEFAULT_TYRE_COUNT,
): THREE.BufferGeometry {
  const k = new Kit(1.2)
  if (compact) {
    const height = count * TYRE_STEP
    return k.cyl(0.365, height, 8, { y: height / 2, colour: 0x242428 }).build()
  }
  for (let i = 0; i < count; i++) {
    k.cyl(0.365, 0.155, 8, {
      y: 0.09 + i * TYRE_STEP,
      colour: i % 2 ? 0x2c2c2e : 0x232326,
    })
    k.cyl(0.315, 0.105, 8, { y: 0.215 + i * TYRE_STEP, colour: 0x18191c })
  }
  return k.build()
}

function detailedTyreStackGeometry(
  style: 'distant' | 'plain' | 'painted' | 'unpainted-tyres' | 'painted-tyre',
  count = DEFAULT_TYRE_COUNT,
): THREE.BufferGeometry {
  // Trace the bottom sidewall, shoulder, tread, top sidewall and inner bead.
  const profile = [
    [0.224, -0.105],
    [0.26, -0.123],
    [0.326, -0.11],
    [0.356, -0.082],
    [0.367, -0.032],
    [0.367, 0.032],
    [0.356, 0.082],
    [0.326, 0.11],
    [0.26, 0.123],
    [0.224, 0.105],
    [0.24, 0],
    [0.224, -0.105],
  ].map(([radius, height]) => new THREE.Vector2(radius, height))
  const tyre =
    style === 'distant'
      ? new THREE.LatheGeometry(
          [0, 1, 3, 6, 8, 9, 11].map((i) => profile[i]),
          8,
        )
      : new THREE.LatheGeometry(
          [0, 1, 3, 6, 8, 9, 11].map((i) => profile[i]),
          10,
        )
  const kit = new Kit(1.2)
  const bandIndex = Math.min(2, count - 1)
  for (let i = 0; i < count; i++) {
    if (style === 'unpainted-tyres' && i === bandIndex) continue
    if (style === 'painted-tyre' && i !== bandIndex) continue
    kit.add(tyre, {
      y: 0.125 + i * TYRE_STEP,
      colour:
        style === 'painted-tyre'
          ? 0xffffff
          : style === 'painted' && i === bandIndex
            ? 0xd9dad5
            : i % 2
              ? 0x303034
              : 0x252529,
    })
  }
  tyre.dispose()
  return kit.build()
}

export function distantTyreStackGeometry() {
  return detailedTyreStackGeometry('distant')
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

function tyreBeltGeometry(count = DEFAULT_TYRE_COUNT): THREE.BufferGeometry {
  const height = count * TYRE_STEP + 0.1
  return new Kit(0.5)
    .box(0.84, height, 0.06, {
      y: height / 2 + 0.01,
      z: -0.4,
      colour: 0xf2f3f0,
    })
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

function tyreBandGeometry(count = DEFAULT_TYRE_COUNT): THREE.BufferGeometry {
  const bandIndex = Math.min(2, count - 1)
  return new Kit(1.0)
    .cyl(0.378, 0.145, 8, {
      y: 0.085 + bandIndex * TYRE_STEP,
      colour: 0xffffff,
    })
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
  count?: number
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
  minimal: [
    'env/tyrestack/minimal',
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
    count: {
      label: 'Tyres',
      initial: DEFAULT_TYRE_COUNT,
      min: 1,
      max: 8,
      step: 1,
    },
  },
  create({
    variant = 'plain',
    detail = 'high',
    count: requested = DEFAULT_TYRE_COUNT,
  }: TyreStackOptions = {}) {
    const count = Number.isFinite(requested)
      ? THREE.MathUtils.clamp(Math.round(requested), 1, 8)
      : DEFAULT_TYRE_COUNT
    const stack = new THREE.Group()
    const stackParts: (keyof typeof parts)[] = []
    if (detail === 'high') {
      stackParts.push(variant === 'band' ? 'detailedBand' : 'detailed')
    } else {
      stackParts.push('plain')
      if (variant === 'band') stackParts.push('band')
    }
    if (variant === 'belt') stackParts.push('belt')

    const ownedGeometries: THREE.BufferGeometry[] = []
    for (const part of stackParts) {
      const { geometry: sharedGeo, material } = tyreStackPart(part)
      let geometry = sharedGeo
      if (count !== DEFAULT_TYRE_COUNT) {
        geometry =
          part === 'detailed'
            ? detailedTyreStackGeometry('plain', count)
            : part === 'detailedBand'
              ? detailedTyreStackGeometry('painted', count)
              : part === 'belt'
                ? tyreBeltGeometry(count)
                : part === 'band'
                  ? tyreBandGeometry(count)
                  : tyreStackGeometry(false, count)
        ownedGeometries.push(geometry)
      }
      const mesh = new THREE.Mesh(geometry, material)
      // Separate the band cap from the banded tyre’s bottom face.
      if (part === 'band') mesh.position.y = -0.005
      mesh.castShadow = true
      mesh.receiveShadow = true
      stack.add(mesh)
    }
    return createInstance(stack, {
      origin: 'ground',
      owned: () => ownedGeometries,
    })
  },
})
