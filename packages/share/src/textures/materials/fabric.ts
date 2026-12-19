import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp } from '../../lib/math'
import { seamlessFbm } from '../share/noise'
import {
  bakeSurface,
  cached,
  type MaterialMaps,
  type RGB,
} from '../share/surface'

export interface FabricOptions extends CachedSurfaceOptions {
  colour?: RGB
}

function create(options: FabricOptions = {}): MaterialMaps {
  const { size = 256, colour = [0.8, 0.8, 0.82] } = options
  return cached(options.key ?? `fabric:${size}:${colour.join()}`, () =>
    bakeSurface(size, 0.9, 1, (u, v, t) => {
      const wu = Math.abs(Math.sin(u * Math.PI * 90))
      const wv = Math.abs(Math.sin(v * Math.PI * 90))
      const weave = (wu + wv) * 0.5
      const fuzz = seamlessFbm(u, v, { freq: 120, octaves: 2, seed: 211 })
      const l = 0.78 + weave * 0.2 + fuzz * 0.1
      t.r = colour[0] * l
      t.g = colour[1] * l
      t.b = colour[2] * l
      t.h = weave * 0.7 + fuzz * 0.3
      t.ao = 0.7 + weave * 0.3
      t.rough = clamp(0.9 - weave * 0.06, 0.6, 1)
      t.metal = 0
    }),
  )
}

export const fabric = defineTexture({ ...textures.fabric, create })

export default textures.fabric
