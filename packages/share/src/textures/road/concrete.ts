import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp, lerp, smoothstep } from '../../lib/math'
import { seamlessFbm, worley } from '../share/noise'
import { bakeSurface, cached, type MaterialMaps } from '../share/surface'

export interface ConcreteOptions extends CachedSurfaceOptions {
  stain?: number
}

function create(options: ConcreteOptions = {}): MaterialMaps {
  const { size = 512, stain = 0.5 } = options
  return cached(options.key ?? `concrete:${size}:${stain}`, () =>
    bakeSurface(size, 1.0, 2, (u, v, t) => {
      const pits = 1 - worley(u, v, 40, 19)
      const macro = seamlessFbm(u, v, { freq: 4, octaves: 5, seed: 61 })
      const grime = seamlessFbm(u * 0.5, v * 3, {
        freq: 6,
        octaves: 4,
        seed: 83,
      })
      let l = 0.46 + macro * 0.14 - pits * 0.16
      l = lerp(l, l * 0.72, stain * smoothstep(0.55, 0.95, grime))
      t.r = l * 1.01
      t.g = l
      t.b = l * 0.96
      t.h = macro * 0.5 - pits * 0.5 + 0.5
      t.ao = 1 - pits * 0.5
      t.rough = clamp(0.88 - macro * 0.1 + pits * 0.08, 0.5, 1)
      t.metal = 0
    }),
  )
}

export const concrete = defineTexture({ ...textures.concrete, create })

export default textures.concrete
