import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { lerp, smoothstep } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export interface ConcreteOptions extends CachedSurfaceOptions {
  stain?: number
  finish?: 'cast' | 'pavement'
}

function pavementPixels(size: number) {
  const mottling = createFbm({ freq: 7, octaves: 3, seed: 41 })
  const paste = createFbm({ freq: 24, octaves: 2, seed: 45 })
  const sand = createFbm({ freq: 115, octaves: 2, seed: 42 })
  const pores = createFbm({ freq: 92, octaves: 2, seed: 43 })
  // Short, shallow marks from finishing the concrete with a broom.
  const broom = createFbm({ freq: 28, octaves: 2, seed: 44 })
  return bakeSurfacePixels(size, (0.65 * size) / 1024, 4, (u, v, t) => {
    const grain = sand(u, v) - 0.5
    const grooves = broom(u, v * 4) - 0.5
    const pits = smoothstep(0.74, 0.92, pores(u, v))
    const tone =
      0.52 +
      (mottling(u, v) - 0.5) * 0.11 +
      (paste(u, v) - 0.5) * 0.075 +
      grain * 0.11 +
      grooves * 0.032 -
      pits * 0.1
    t.r = tone * 1.023
    t.g = tone
    t.b = tone * 0.957
    t.h = 0.5 + grain * 0.15 + grooves * 0.09 - pits * 0.12
    t.ao = 1 - pits * 0.13
    t.rough = 0.96 + grain * 0.06 + pits * 0.04
  })
}

function surface(options: ConcreteOptions = {}) {
  const { size = 512, stain = 0.5 } = options
  if (options.finish === 'pavement') {
    return {
      key: options.key ?? `concrete:pavement:${size}`,
      bake: () => pavementPixels(size),
    }
  }
  const mottlingAt = createFbm({ freq: 4, octaves: 4, seed: 31 })
  const grainAt = createFbm({ freq: 42, octaves: 3, seed: 32 })
  const blotchesAt = createFbm({ freq: 11, octaves: 4, seed: 33 })
  const formworkAt = createFbm({ freq: 7, octaves: 3, seed: 35 })
  const poresAt = createFbm({ freq: 64, octaves: 2, seed: 37 })
  const saltAt = createFbm({ freq: 2, octaves: 3, seed: 38 })
  return {
    key: options.key ?? `concrete:${size}:${stain}`,
    bake: () =>
      bakeSurfacePixels(size, 1, 2, (u, v, t) => {
        // Match the slab's cast surface with periodic sampling and no edge mask.
        const base = mottlingAt(u, v)
        const fine = grainAt(u, v)
        const blotch = blotchesAt(u, v)
        const form = smoothstep(0.35, 0.72, formworkAt(u * 3, v))
        const pits = smoothstep(0.78, 0.92, poresAt(u, v)) * 0.55
        const deposits = smoothstep(0.62, 0.88, saltAt(u * 4, v)) * 0.35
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
