import { clamp, lerp, smoothstep } from '../../lib/math'
import { createFbm, makeRng } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'
import type { CachedSurfaceOptions } from '../types'
import textures from './textures'

const WORLD_SIZE = 3

function bakeTurf(size: number) {
  const rng = makeRng(9271)
  const moistureAt = createFbm({ freq: 5, octaves: 4, seed: 37 })
  const densityAt = createFbm({ freq: 27, octaves: 3, seed: 59 })
  const soilAt = createFbm({ freq: 128, octaves: 2, seed: 71 })
  const coverage = new Float32Array(size * size)
  const foliage = new Float32Array(size * size)
  const height = new Float32Array(size * size)

  // Rasterize short, tapered blades in a periodic tile. Blades crossing one
  // edge continue at the opposite edge, including their height profiles.
  for (let blade = 0; blade < 72_000; blade++) {
    const u = rng()
    const v = rng()
    const density = densityAt(u, v)
    if (rng() > smoothstep(0.12, 0.64, density)) continue

    const x = u * size
    const y = v * size
    const angle = rng.range(0, 2 * Math.PI)
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const length = (rng.range(0.009, 0.035) * size) / WORLD_SIZE
    const width = (rng.range(0.002, 0.006) * size) / WORLD_SIZE
    const tone = rng.range(0.18, 0.82)
    const endX = x + length * dx
    const endY = y + length * dy
    const minX = Math.floor(Math.min(x, endX) - width)
    const maxX = Math.ceil(Math.max(x, endX) + width)
    const minY = Math.floor(Math.min(y, endY) - width)
    const maxY = Math.ceil(Math.max(y, endY) + width)

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const ox = px + 0.5 - x
        const oy = py + 0.5 - y
        const along = ox * dx + oy * dy
        const across = Math.abs(oy * dx - ox * dy)
        const tip = clamp(along / length, 0, 1)
        const edge = Math.min(along, length - along, width * (1 - tip) - across)
        const alpha = clamp(0.5 + edge, 0, 1)
        if (alpha === 0) continue

        const i = ((py + size) % size) * size + ((px + size) % size)
        coverage[i] = lerp(coverage[i], 1, alpha)
        foliage[i] = lerp(foliage[i], tone, alpha)
        height[i] = Math.max(height[i], alpha * (0.35 + tip * 0.65))
      }
    }
  }

  return bakeSurfacePixels(size, 0.65, WORLD_SIZE, (u, v, t) => {
    const i = Math.floor(v * size + 0.5) * size + Math.floor(u * size + 0.5)
    const moisture = moistureAt(u, v)
    const density = densityAt(u, v)
    const soil = soilAt(u, v)
    const dry = 1 - smoothstep(0.28, 0.66, moisture)
    const green = 0.36 + (density - 0.5) * 0.14 + (soil - 0.5) * 0.06
    const blade = foliage[i] - coverage[i] * 0.5
    const bare = (1 - smoothstep(0.14, 0.45, density)) * (1 - coverage[i])

    t.r = lerp(green * (0.71 + dry * 0.26) + blade * 0.19, 0.29, bare)
    t.g = lerp(green + blade * 0.22, 0.25, bare)
    t.b = lerp(green * (0.57 - dry * 0.11) + blade * 0.11, 0.17, bare)
    t.h = height[i] * 0.48 + density * 0.22 + soil * 0.12
    t.ao = 0.8 + density * 0.2
    t.rough = 0.91 + bare * 0.07
  })
}

export const turf = defineSurfaceTexture(
  textures.turf,
  ({ size = 768, key = `turf:${size}` }: CachedSurfaceOptions = {}) => ({
    key,
    bake: () => bakeTurf(size),
  }),
)

export default textures.turf
