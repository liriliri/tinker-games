import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { TextureOptions, MaskData } from '../types'
import * as THREE from 'three'
import { clamp, fbm, hash2 } from '../../lib/math'

export interface WetnessOptions extends TextureOptions {
  seed?: number
}

/**
 * Saltline-style wetness height field (R). Higher = dry plateaus;
 * carved basins go low so the shader can form puddle → soak → damp.
 * Pass a different `seed` each run so puddle layout changes.
 */
function create({ size = 256, seed = 0 }: WetnessOptions = {}): MaskData {
  const s = seed | 0
  // Slightly fewer than the dense layout — still a handful of puddles.
  const basinCount = 8 + ((hash2(s, 1, 11) * 4) | 0)
  const basins: Array<{ x: number; y: number; r: number; depth: number }> = []
  for (let i = 0; i < basinCount; i += 1) {
    basins.push({
      x: 0.12 + hash2(i, 2, s) * 0.76,
      y: 0.12 + hash2(i, 7, s + 3) * 0.76,
      r: 0.026 + hash2(i, 4, s + 5) * 0.045,
      depth: 0.5 + hash2(i, 8, s + 9) * 0.4,
    })
  }

  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size
      const v = y / size
      let height =
        fbm(u * 4, v * 4, s + 80, 5) * 0.55 +
        fbm(u * 11, v * 11, s + 81, 3) * 0.28 +
        fbm(u * 29, v * 29, s + 82, 2) * 0.12

      const warp =
        (fbm(u * 8, v * 8, s + 94, 3) - 0.5) * 0.025 +
        (fbm(u * 20, v * 20, s + 95, 2) - 0.5) * 0.012
      for (const basin of basins) {
        const dx = (u - basin.x + warp) / basin.r
        const dy = (v - basin.y - warp * 0.6) / (basin.r * 0.75)
        const d = Math.hypot(dx, dy)
        const carve = (1 - clamp(d * d, 0, 1)) * basin.depth
        height -= carve
      }

      const pixel = (y * size + x) * 4
      const byte = Math.round(clamp(height, 0, 1) * 255)
      data[pixel] = byte
      data[pixel + 1] = byte
      data[pixel + 2] = byte
      data[pixel + 3] = 255
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  // Clamp — field maps to 0..1 once; no tiling outside the arena.
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  texture.colorSpace = THREE.NoColorSpace
  return { texture, data, size }
}

export const wetness = defineTexture({ ...textures.wetness, create })

export default textures.wetness
