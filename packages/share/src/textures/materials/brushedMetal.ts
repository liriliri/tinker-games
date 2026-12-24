import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export interface BrushedMetalOptions extends CachedSurfaceOptions {
  roughBase?: number
  anisotropy?: number
}

function surface(options: BrushedMetalOptions = {}) {
  const { size = 512, roughBase = 0.28, anisotropy = 1 } = options
  const streakAt = createFbm({ freq: 300, octaves: 3, seed: 13 })
  const macroAt = createFbm({ freq: 5, octaves: 3, seed: 71 })
  return {
    key: options.key ?? `metal:${size}:${roughBase}:${anisotropy}`,
    bake: () =>
      bakeSurfacePixels(size, 0.6, 0.3, (u, v, t) => {
        const streak = streakAt(u, v * 0.02)
        const macro = macroAt(u, v)
        const l = 0.62 + streak * 0.14 + macro * 0.06
        t.r = l
        t.g = l * 0.995
        t.b = l * 0.98
        t.h = streak * 0.6 + macro * 0.4
        t.ao = 1
        t.rough = clamp(
          roughBase + streak * 0.22 * anisotropy + macro * 0.08,
          0.05,
          0.9,
        )
        t.metal = 1
      }),
  }
}

export const brushedMetal = defineSurfaceTexture(textures.brushedMetal, surface)

export default textures.brushedMetal
