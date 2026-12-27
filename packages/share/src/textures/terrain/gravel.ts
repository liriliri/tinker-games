import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp } from '../../lib/math'
import { createFbm, createWorley } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export type GravelOptions = CachedSurfaceOptions

function surface(options: GravelOptions = {}) {
  const { size = 512 } = options
  const fineAt = createFbm({ freq: 150, octaves: 2, seed: 29 })
  const coarseStonesAt = createWorley(26, 5)
  const fineStonesAt = createWorley(55, 17)
  return {
    key: options.key ?? `gravel:${size}`,
    bake: () =>
      bakeSurfacePixels(
        size,
        2.6,
        1.5,
        (u, v, t) => {
          const s1 = 1 - coarseStonesAt(u, v)
          const s2 = 1 - fineStonesAt(u, v)
          const s3 = fineAt(u, v)
          const stone = clamp(s1 * 0.7 + s2 * 0.45, 0, 1)
          const l = 0.34 + stone * 0.24 + s3 * 0.06
          t.r = l * 1.06
          t.g = l
          t.b = l * 0.86
          t.h = stone * 0.85 + s3 * 0.15
          t.ao = 0.5 + stone * 0.5
          t.rough = clamp(0.9 - stone * 0.12, 0.6, 1)
          t.metal = 0
        },
        true,
      ),
  }
}

export const gravel = defineSurfaceTexture(textures.gravel, surface)

export default textures.gravel
