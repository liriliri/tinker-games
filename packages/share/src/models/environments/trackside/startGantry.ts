import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'

import { addStartLights, columns } from './share/startLights'
import models from './models'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import { railMaps } from '../../../lib/models/surfaces'

const trussY = 9.8
const railOffset = 0.55
const railSize = 0.2
const legH = trussY - railOffset - railSize / 2

export const gantryFooting = { width: 2, depth: 1.7 }

export function gantryFootingX(span: number, side: number): number {
  return side * (span / 2 - 0.6 - 1.15 / 2)
}

function startGantryGeometry(
  span: number,
  footingY?: GantryOptions['footingY'],
): THREE.BufferGeometry {
  const k = new Kit(0.35)
  for (const dy of [-railOffset, railOffset]) {
    for (const dz of [-0.5, 0.5])
      k.box(span, railSize, railSize, { y: trussY + dy, z: dz })
  }
  // A central tie also supports the scaled light bar on narrow spans.
  if (span < 14) k.box(span - 3.6, 0.12, 1.05, { y: legH + 0.06 })
  const steel = 0xaebac5
  const joint = 0x667684
  const bays = 2 * Math.ceil(span / 3.4)
  const pitch = (span - 1.2) / bays
  const rise = railOffset * 2
  for (let i = 0; i <= bays; i++) {
    const x = (i - bays / 2) * pitch
    const sign = i % 2 ? 1 : -1
    for (const z of [-0.5, 0.5]) {
      if (i < bays)
        k.box(Math.hypot(pitch, rise), 0.12, 0.12, {
          x: x + pitch / 2,
          y: trussY,
          z,
          rz: sign * Math.atan2(rise, pitch),
          colour: steel,
        })
      k.box(0.29, 0.28, 0.036, {
        x,
        y: trussY - sign * railOffset,
        z: z * 1.23,
        colour: joint,
      })
    }
    k.box(0.13, 0.13, 1.12, { x, y: trussY - sign * railOffset })
    if (i % 4 === 0) {
      for (const z of [-0.5, 0.5])
        k.box(0.11, rise, 0.11, { x, y: trussY, z, colour: steel })
    }
  }
  for (const side of [-1, 1]) {
    const x = gantryFootingX(span, side)
    const lx = x + (side * 1.15) / 2
    const bottom = footingY?.(x) ?? 0
    const height = legH - bottom
    for (const z of [-0.55, 0.55])
      for (const post of [lx, lx - side * 1.15]) {
        k.box(0.26, height, 0.26, { x: post, y: bottom + height / 2, z })
        k.box(0.48, 0.09, 0.48, {
          x: post,
          y: bottom + 0.445,
          z,
          colour: joint,
        })
        for (const dx of [-0.17, 0.17])
          for (const dz of [-0.17, 0.17])
            k.cyl(0.039, 0.056, 6, {
              x: post + dx,
              y: bottom + 0.515,
              z: z + dz,
            })
      }
    const sections = 7
    const step = (height - 0.9) / sections
    const angle = Math.atan2(1.15, step)
    const brace = Math.hypot(1.15, step) - 0.12 * Math.tan(angle)
    for (let i = 0; i < sections; i++) {
      const y = bottom + 0.9 + i * step
      for (const z of [-0.55, 0.55]) {
        k.box(1.15, 0.12, 0.12, { x, y, z })
        k.box(0.12, brace, 0.12, {
          x,
          y: y + step / 2,
          z,
          rz: angle * (i % 2 ? 1 : -1),
          colour: steel,
        })
      }
      for (const post of [lx, lx - side * 1.15])
        k.box(0.12, 0.12, 1.1, { x: post, y, colour: steel })
    }
    // Access ladder on the outer face of the tower.
    const ladderX = lx + side * 0.31
    for (const z of [-0.25, 0.25]) {
      k.box(0.068, height, 0.065, {
        x: ladderX,
        y: bottom + height / 2,
        z,
        colour: joint,
      })
      for (let i = 0; i <= sections; i += 2)
        k.box(0.31, 0.065, 0.065, {
          x: lx + side * 0.155,
          y: bottom + 0.9 + i * step,
          z,
        })
    }
    for (let y = bottom + 0.68; y < legH; y += 0.33)
      k.box(0.045, 0.045, 0.5, { x: ladderX, y, colour: steel })
    k.box(1.63, 0.19, 1.43, { x, y: legH - 0.09, colour: joint })
    k.box(gantryFooting.width, 0.4, gantryFooting.depth, {
      x,
      y: bottom + 0.2,
      colour: 0xd0d4d8,
    })
    // Top cap and aviation obstruction beacon matching f1-rain-race.
    k.box(0.55, 0.42, 1.35, {
      x,
      y: trussY + railOffset + 0.31,
      colour: 0xd6d9dc,
    })
    k.cyl(0.08, 0.2, 8, { x, y: trussY + railOffset + 0.62, colour: 0xd92c24 })
  }
  return k.projectBoxUVs(2).build()
}

function startGantryMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    ...mapsToMaterial(railMaps()),
    vertexColors: true,
    color: 0xd2d6da,
    roughness: 0.8,
    metalness: 0.85,
    envMapIntensity: 1.2,
  })
}

const DEFAULT_GANTRY_SPAN = 37.2
const defaultLit = 2

interface GantryOptions {
  span?: number
  /** Omit the light assembly for DRS zones. */
  frameOnly?: boolean
  /** Bottom of each footing in gantry-local metres. */
  footingY?: (x: number) => number
  /** Number of illuminated columns, starting from the left. */
  lit?: number
}

export const startGantry = defineModel({
  ...models.startGantry,
  parameters: {
    span: {
      label: 'Span (m)',
      initial: DEFAULT_GANTRY_SPAN,
      min: 5,
      max: 60,
      step: 0.1,
    },
    lit: {
      label: 'Lit columns',
      initial: defaultLit,
      min: 0,
      max: columns,
      step: 1,
    },
  },
  create({
    span = DEFAULT_GANTRY_SPAN,
    lit = defaultLit,
    frameOnly = false,
    footingY,
  }: GantryOptions = {}) {
    const group = new THREE.Group()
    const shared = !footingY && span === DEFAULT_GANTRY_SPAN
    const geometry = shared
      ? assets.geometry(`env/gantry-${span}`, () => startGantryGeometry(span))
      : startGantryGeometry(span, footingY)
    const frame = new THREE.Mesh(
      geometry,
      assets.material('env/gantryMat', startGantryMaterial),
    )
    frame.castShadow = frame.receiveShadow = true
    group.add(frame)
    const setLights = frameOnly
      ? undefined
      : addStartLights(group, span, legH, lit)
    return {
      ...createInstance(group, {
        origin: 'native',
        owned: (mesh) => (mesh === frame && !shared ? [geometry] : []),
      }),
      setLights,
    }
  },
})
