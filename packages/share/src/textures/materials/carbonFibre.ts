import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp } from '../../lib/math'
import { seamlessFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

export interface CarbonFibreOptions extends CachedSurfaceOptions {
  tows?: number
  tint?: number
}

function surface(options: CarbonFibreOptions = {}) {
  const { size = 512, tows = 12, tint = 0.0 } = options
  return {
    key: options.key ?? `carbon:${size}:${tows}:${tint}`,
    bake: () =>
      bakeSurfacePixels(size, 1.1, 0.25, (u, v, t) => {
        const su = u * tows
        const sv = v * tows
        const cu = Math.floor(su)
        const cv = Math.floor(sv)
        const fu = su - cu
        const fv = sv - cv
        const over = ((cu + cv) & 2) === 0
        const along = over ? fv : fu
        const across = over ? fu : fv
        const bulge = Math.sin(Math.PI * clamp(across, 0, 1))
        const fil = seamlessFbm(over ? u : v, over ? v * 0.06 : u * 0.06, {
          freq: 220,
          octaves: 2,
          seed: 9,
        })
        const shade = 0.045 + bulge * 0.055 + fil * 0.03
        t.r = shade * (1 + tint * 0.8)
        t.g = shade
        t.b = shade * (1 + tint * 0.2 + 0.1)
        t.h = bulge * 0.8 + fil * 0.08 + (over ? 0.12 : 0)
        t.ao = 0.55 + bulge * 0.45
        t.rough = clamp(0.26 + (1 - bulge) * 0.26 + fil * 0.05, 0.15, 0.75)
        t.metal = 0.0
        void along
      }),
  }
}

export const carbonFibre = defineSurfaceTexture(textures.carbonFibre, surface)

export default textures.carbonFibre
