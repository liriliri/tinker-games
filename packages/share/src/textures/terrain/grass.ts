import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp, lerp } from '../../lib/math'
import { seamlessFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export interface GrassOptions extends CachedSurfaceOptions {
  dry?: number
}

function surface(options: GrassOptions = {}) {
  const { size = 512, dry = 0.25 } = options
  return {
    key: options.key ?? `grass:${size}:${dry}`,
    bake: () =>
      bakeSurfacePixels(size, 1.4, 3, (u, v, t) => {
        const blades = seamlessFbm(u, v, { freq: 190, octaves: 3, seed: 101 })
        const clump = seamlessFbm(u, v, { freq: 9, octaves: 4, seed: 113 })
        const macro = seamlessFbm(u, v, { freq: 2.5, octaves: 3, seed: 127 })
        const dryness = clamp(dry + macro * 0.5 - 0.2, 0, 1)
        const g = 0.2 + clump * 0.16 + blades * 0.1
        t.r = lerp(g * 0.42, g * 0.95, dryness)
        t.g = lerp(g * 1.05, g * 0.88, dryness * 0.5)
        t.b = lerp(g * 0.26, g * 0.42, dryness)
        t.h = blades * 0.6 + clump * 0.4
        t.ao = 0.7 + clump * 0.3
        t.rough = clamp(0.92 - clump * 0.08, 0.6, 1)
        t.metal = 0
      }),
  }
}

export const grass = defineSurfaceTexture(textures.grass, surface)

export default textures.grass
