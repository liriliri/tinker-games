import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
  type RGB,
} from '../../lib/textures/surface'

export interface FabricOptions extends CachedSurfaceOptions {
  colour?: RGB
}

function surface(options: FabricOptions = {}) {
  const { size = 256, colour = [0.8, 0.8, 0.82] } = options
  const fuzzAt = createFbm({ freq: 120, octaves: 2, seed: 211 })
  return {
    key: options.key ?? `fabric:${size}:${colour.join()}`,
    bake: () =>
      bakeSurfacePixels(size, 0.9, 1, (u, v, t) => {
        const wu = Math.abs(Math.sin(u * Math.PI * 90))
        const wv = Math.abs(Math.sin(v * Math.PI * 90))
        const weave = (wu + wv) * 0.5
        const fuzz = fuzzAt(u, v)
        const l = 0.78 + weave * 0.2 + fuzz * 0.1
        t.r = colour[0] * l
        t.g = colour[1] * l
        t.b = colour[2] * l
        t.h = weave * 0.7 + fuzz * 0.3
        t.ao = 0.7 + weave * 0.3
        t.rough = clamp(0.9 - weave * 0.06, 0.6, 1)
        t.metal = 0
      }),
  }
}

export const fabric = defineSurfaceTexture(textures.fabric, surface)

export default textures.fabric
