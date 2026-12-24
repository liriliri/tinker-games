import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export interface RubberOptions extends CachedSurfaceOptions {
  scuff?: number
}

function surface(options: RubberOptions = {}) {
  const { size = 512, scuff = 0.3 } = options
  const grainAt = createFbm({ freq: 140, octaves: 3, seed: 31 })
  const blotchAt = createFbm({ freq: 6, octaves: 4, seed: 57 })
  const warpAt = createFbm({ freq: 8, seed: 3 })
  return {
    key: options.key ?? `rubber:${size}:${scuff}`,
    bake: () =>
      bakeSurfacePixels(size, 1.0, 0.5, (u, v, t) => {
        const grain = grainAt(u, v)
        const blotch = blotchAt(u, v)
        const flow = Math.abs(Math.sin((v + warpAt(u, v) * 0.1) * Math.PI * 60))
        const l = 0.032 + grain * 0.022 + blotch * 0.018 + flow * 0.006
        t.r = l
        t.g = l * 0.99
        t.b = l * 1.02
        t.h = grain * 0.5 + flow * 0.2 + blotch * 0.3
        t.ao = 0.85 + grain * 0.15
        t.rough = clamp(0.86 - blotch * scuff * 0.35 + grain * 0.06, 0.35, 1)
        t.metal = 0
      }),
  }
}

export const rubber = defineSurfaceTexture(textures.rubber, surface)

export default textures.rubber
