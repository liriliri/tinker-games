import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { lerp, smoothstep } from '../../lib/math'
import { seamlessFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export interface ConcreteOptions extends CachedSurfaceOptions {
  stain?: number
}

function surface(options: ConcreteOptions = {}) {
  const { size = 512, stain = 0.5 } = options
  const mottling = { freq: 4, octaves: 4, seed: 31 }
  const grain = { freq: 42, octaves: 3, seed: 32 }
  const blotches = { freq: 11, octaves: 4, seed: 33 }
  const formwork = { freq: 7, octaves: 3, seed: 35 }
  const pores = { freq: 64, octaves: 2, seed: 37 }
  const salt = { freq: 2, octaves: 3, seed: 38 }
  return {
    key: options.key ?? `concrete:${size}:${stain}`,
    bake: () =>
      bakeSurfacePixels(size, 1, 2, (u, v, t) => {
        // Match the slab's cast surface with periodic sampling and no edge mask.
        const base = seamlessFbm(u, v, mottling)
        const fine = seamlessFbm(u, v, grain)
        const blotch = seamlessFbm(u, v, blotches)
        const form = smoothstep(0.35, 0.72, seamlessFbm(u * 3, v, formwork))
        const pits = smoothstep(0.78, 0.92, seamlessFbm(u, v, pores)) * 0.55
        const deposits =
          smoothstep(0.62, 0.88, seamlessFbm(u * 4, v, salt)) * 0.35
        const dirt = smoothstep(0.45, 0.88, base) * stain * 0.4
        const tone =
          0.68 +
          (blotch - 0.5) * 0.1 +
          (form - 0.5) * 0.03 +
          (fine - 0.5) * 0.04 -
          pits * 0.035

        t.r = lerp(lerp(tone * 1.035, 0.55, dirt), 0.88, deposits)
        t.g = lerp(lerp(tone * 1.008, 0.52, dirt), 0.86, deposits)
        t.b = lerp(lerp(tone * 0.97, 0.48, dirt), 0.82, deposits)
        t.h = 0.58 + (fine - 0.5) * 0.2 + (form - 0.5) * 0.055 - pits * 0.1
        t.ao = 1 - pits * 0.15
        t.rough =
          0.78 + fine * 0.14 + pits * 0.1 - dirt * 0.12 - deposits * 0.06
        t.metal = 0
      }),
  }
}

export const concrete = defineSurfaceTexture(textures.concrete, surface)

export default textures.concrete
