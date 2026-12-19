import { clamp } from '../../lib/math'
import { seamlessFbm } from '../share/noise'
import { bakeSurface, cached, type MaterialMaps } from '../share/surface'

export interface RubberOptions {
  size?: number
  scuff?: number
  key?: string
}

export function rubber(options: RubberOptions = {}): MaterialMaps {
  const { size = 512, scuff = 0.3 } = options
  return cached(options.key ?? `rubber:${size}:${scuff}`, () =>
    bakeSurface(size, 1.0, 0.5, (u, v, t) => {
      const grain = seamlessFbm(u, v, { freq: 140, octaves: 3, seed: 31 })
      const blotch = seamlessFbm(u, v, { freq: 6, octaves: 4, seed: 57 })
      const flow = Math.abs(
        Math.sin(
          (v + seamlessFbm(u, v, { freq: 8, seed: 3 }) * 0.1) * Math.PI * 60,
        ),
      )
      const l = 0.032 + grain * 0.022 + blotch * 0.018 + flow * 0.006
      t.r = l
      t.g = l * 0.99
      t.b = l * 1.02
      t.h = grain * 0.5 + flow * 0.2 + blotch * 0.3
      t.ao = 0.85 + grain * 0.15
      t.rough = clamp(0.86 - blotch * scuff * 0.35 + grain * 0.06, 0.35, 1)
      t.metal = 0
    }),
  )
}
