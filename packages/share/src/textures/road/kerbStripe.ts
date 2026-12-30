import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp, lerp, smoothstep } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
  type RGB,
} from '../../lib/textures/surface'

export interface KerbStripeOptions extends CachedSurfaceOptions {
  a?: RGB
  c?: RGB
  blocks?: number
  ribs?: number
  bands?: boolean
  ribCycles?: number
  precast?: boolean
}

// Two contiguous blocks per repeat. The mortar occupies the last 26 mm.
export const KERB_PITCH = 0.9 + 0.026
const TILE_LENGTH = 2 * KERB_PITCH

/** U runs along the kerb, V across it. Bake relief once for the standard PBR shader. */
function surface(options: KerbStripeOptions = {}) {
  const {
    size = 512,
    precast = false,
    a = [0.72, 0.1, 0.12],
    c = [0.9, 0.9, 0.88],
    blocks = 8,
    ribs = 1,
    bands = true,
    ribCycles = 44,
  } = options
  const key =
    options.key ??
    `kerb:${size}:${a.join()}:${c.join()}:${blocks}:${ribs}:${bands}:${ribCycles}:${precast}`
  const worldSize = precast ? TILE_LENGTH : 4
  const grimeAt = createFbm({ freq: 12, octaves: 4, seed: 173 })
  const gritAt = createFbm({ freq: 46, octaves: 3, seed: 191 })
  const rubberAt = createFbm({ freq: 7, octaves: 3, seed: 199 })
  return {
    key,
    bake: () =>
      bakeSurfacePixels(
        size,
        (0.02 * size) / (8 * worldSize),
        worldSize,
        (u, v, t) => {
          const band = Math.floor(u * blocks)
          const red = (band & 1) === 0
          const col: RGB = bands ? (red ? a : c) : [1, 1, 1]
          const grime = grimeAt(u, v)
          // Grit frequency 46: 180 was a 2.8 px feature at 512 — pure Nyquist mush.
          const grit = gritAt(u, v)
          const rubberMark = smoothstep(0.55, 0.95, rubberAt(u * 0.7, v))
          const rib = ribs
            ? 0.5 - 0.5 * Math.cos(u * Math.PI * 2 * ribCycles)
            : 0.5
          // The casting's own arris: the outer 4 cm of the top face rolls off.
          const edge = smoothstep(0.0, 0.06, v) * smoothstep(0.0, 0.1, 1 - v)
          const base = bands ? 0.85 : 0.9
          let l = base + grit * 0.09 - grime * 0.16
          l *= lerp(1, 0.62, rubberMark * 0.8)
          t.r = col[0] * l
          t.g = col[1] * l
          t.b = col[2] * l
          t.h = rib * 0.62 * edge + edge * 0.26 + grit * 0.12
          t.ao = 0.72 + 0.28 * edge - rib * 0.1
          t.rough = clamp(0.62 + grime * 0.25 + rubberMark * 0.1, 0.35, 1)
          t.metal = 0
          if (precast) {
            // Six 150 mm sawtooth grooves, then a recessed expansion joint.
            const d = (u * worldSize) % KERB_PITCH
            const phase = (d % 0.15) / 0.15
            const groove =
              d < 0.9 ? Math.min(phase / 0.28, (1 - phase) / 0.72) : 0
            const joint =
              smoothstep(0.9, 0.905, d) *
              smoothstep(KERB_PITCH, KERB_PITCH - 0.005, d)
            const shade = 1 - groove * 0.105
            const mortar = 0.38 * l
            t.r = lerp(t.r * shade, mortar, joint)
            t.g = lerp(t.g * shade, mortar, joint)
            t.b = lerp(t.b * shade, mortar, joint)
            // The height field is in units of 20 mm.
            t.h -= edge * (0.25 * groove + 0.3 * joint)
            t.ao *= 1 - 0.08 * groove - 0.2 * joint
            t.rough = lerp(t.rough, 0.94, joint)
          }
        },
      ),
  }
}

export const kerbStripe = defineSurfaceTexture(textures.kerbStripe, surface)

export default textures.kerbStripe

export const trackKerbs = {
  flat: {
    size: 512,
    precast: true,
    blocks: 2,
    ribs: 0,
    a: [0.694, 0.302, 0.298],
    c: [0.854, 0.847, 0.834],
    key: 'track/kerb-precast',
  },
  sausage: {
    size: 256,
    blocks: 3,
    ribs: 0,
    a: [0.78, 0.55, 0.04],
    c: [0.1, 0.1, 0.1],
    key: 'track/kerb-sausage',
  },
} satisfies Record<string, KerbStripeOptions>

export const negativeKerb = { size: 512, stain: 0.6, key: 'track/neg-concrete' }
