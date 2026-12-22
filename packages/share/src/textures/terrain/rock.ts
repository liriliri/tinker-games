import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { TextureOptions } from '../types'
import * as THREE from 'three'
import { clamp, fbm, smoothstep } from '../../lib/math'
import {
  dataToTexture,
  heightToNormalData,
  type SurfaceMaps,
} from '../../lib/textures/texture'

/** Light cool-grey stone — soft mottling only, no hairline cracks. */
function create({ size = 256 }: TextureOptions = {}): SurfaceMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size
      const v = y / size
      const index = y * size + x

      const big = fbm(u * 4, v * 4, 41, 4, 4)
      const mid = fbm(u * 12, v * 12, 42, 3, 12)
      const fine = fbm(u * 28, v * 28, 43, 2, 28)
      const form = fbm(u * 7, v * 7, 44, 3, 7)

      // Soft pits only — no crack ridges.
      const pore =
        smoothstep(0.82, 0.95, fbm(u * 28, v * 28, 45, 2, 28)) *
        smoothstep(0.35, 0.75, fine) *
        0.55

      let h =
        0.55 + (mid - 0.5) * 0.1 + (fine - 0.5) * 0.04 + (form - 0.5) * 0.05
      h -= pore * 0.1
      height[index] = clamp(h, 0, 1)

      const shade = 0.72 + big * 0.08 + (mid - 0.5) * 0.05 + (form - 0.5) * 0.02
      let r = shade * (0.98 + (fine - 0.5) * 0.02)
      let g = shade * (0.99 + (fine - 0.5) * 0.015)
      let b = shade * (1.02 + (mid - 0.5) * 0.02)
      r *= 1 - pore * 0.12
      g *= 1 - pore * 0.12
      b *= 1 - pore * 0.1

      const pixel = index * 4
      albedo[pixel] = Math.round(clamp(r, 0, 1) * 255)
      albedo[pixel + 1] = Math.round(clamp(g, 0, 1) * 255)
      albedo[pixel + 2] = Math.round(clamp(b, 0, 1) * 255)
      albedo[pixel + 3] = 255

      const roughness = 0.88 + (mid - 0.5) * 0.06 + pore * 0.04
      const rb = Math.round(clamp(roughness, 0, 1) * 255)
      rough[pixel] = rb
      rough[pixel + 1] = rb
      rough[pixel + 2] = rb
      rough[pixel + 3] = 255
    }
  }

  return {
    map: dataToTexture(albedo, size, THREE.SRGBColorSpace),
    roughnessMap: dataToTexture(rough, size, THREE.NoColorSpace),
    normalMap: dataToTexture(
      heightToNormalData(height, size, 1.4, true),
      size,
      THREE.NoColorSpace,
    ),
  }
}

export const rock = defineTexture({ ...textures.rock, create })

export default textures.rock
