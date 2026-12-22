import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { TextureOptions } from '../types'
import * as THREE from 'three'
import { clamp, fbm, hash2, smoothstep } from '../../lib/math'
import {
  dataToTexture,
  heightToNormalData,
  writeGray,
  writeRgba,
  type SurfaceMaps,
} from '../../lib/textures/texture'

/**
 * Concrete panel slab (ironfrontier-inspired): soft seams, mottling, formwork
 * bands, light dirt. Each UV unit ≈ one world unit of panel.
 */
function create({ size = 512 }: TextureOptions = {}): SurfaceMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  const crack = new Float32Array(size * size)

  // A few soft hairlines — variation without a cracked look.
  for (let k = 0; k < 7; k += 1) {
    let x = hash2(k, 1, 5) * size
    let y = hash2(k, 2, 5) * size
    let a = hash2(k, 3, 5) * Math.PI * 2
    const len = 50 + hash2(k, 4, 5) * 120
    for (let s = 0; s < len; s += 1) {
      a += (hash2(k * 17 + s, 6, 5) - 0.5) * 0.5
      x += Math.cos(a)
      y += Math.sin(a)
      const w = 0.65 * (1 - s / len) + 0.2
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const px = ((((x + ox) % size) + size) % size) | 0
          const py = ((((y + oy) % size) + size) % size) | 0
          const d = Math.hypot(ox, oy)
          if (d < w + 0.55) {
            const i = py * size + px
            crack[i] = Math.max(crack[i], clamp(w + 0.55 - d, 0, 1) * 0.5)
          }
        }
      }
    }
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size
      const v = y / size
      const index = y * size + x
      const n1 = fbm(u * 3.5, v * 3.5, 31, 5, 4)
      const n2 = fbm(u * 42, v * 42, 32, 3, 42)
      const n3 = fbm(u * 11, v * 11, 33, 4, 11)
      const n4 = fbm(u * 2.2, v * 2.2, 34, 5, 2)
      const n5 = fbm(u * 18, v * 7, 35, 3, 18) // formwork streaks
      const n6 = fbm(u * 9, v * 22, 36, 3, 9)
      const pore = fbm(u * 64, v * 64, 37, 2, 64)

      // Soft panel edge — faint groove only.
      const edge = Math.min(u, 1 - u, v, 1 - v)
      const seam = smoothstep(0.014, 0.004, edge) * 0.4
      const near = smoothstep(0.055, 0.0, edge) * 0.55
      const cr = crack[index]

      // Broad value + fine grain + light formwork ribs.
      const form =
        smoothstep(0.35, 0.72, n5) * 0.55 + smoothstep(0.4, 0.75, n6) * 0.35
      const pits = smoothstep(0.78, 0.92, pore) * 0.55

      height[index] = clamp(
        0.58 +
          (n2 - 0.5) * 0.2 +
          (n1 - 0.5) * 0.14 +
          (form - 0.4) * 0.08 -
          seam * 0.3 -
          cr * 0.2 -
          near * 0.04 -
          pits * 0.1,
        0,
        1,
      )

      const stain = smoothstep(0.45, 0.88, n1)
      const dirt = smoothstep(0.3, 0.82, n4)
      const blotch = smoothstep(0.4, 0.78, n3)
      const speck = n2 > 0.76 ? 0.07 : 0
      const salt = smoothstep(0.62, 0.88, fbm(u * 8, v * 1.4, 38, 3, 8)) * 0.35
      const warm = fbm(u * 5, v * 5, 39, 3, 5)

      // Bright pour; mottling / dirt / salt stay subtle.
      let g = 0.68 + (n3 - 0.5) * 0.1 + speck * 0.35 - stain * 0.05
      g += (blotch - 0.5) * 0.05 + (form - 0.45) * 0.03
      let r = g * (1.02 + warm * 0.03)
      let gg = g * (1.0 + (1 - warm) * 0.015)
      let b = g * (0.96 + (1 - warm) * 0.02)

      const dk = clamp(dirt * 0.28 + near * 0.14 + stain * 0.1, 0, 1)
      r = r * (1 - dk) + 0.55 * dk
      gg = gg * (1 - dk) + 0.52 * dk
      b = b * (1 - dk) + 0.48 * dk

      // Pale efflorescence streaks near seams / damp.
      r = r * (1 - salt) + 0.88 * salt
      gg = gg * (1 - salt) + 0.86 * salt
      b = b * (1 - salt) + 0.82 * salt

      r *= 1 - seam * 0.12 - cr * 0.1 - pits * 0.05
      gg *= 1 - seam * 0.12 - cr * 0.1 - pits * 0.05
      b *= 1 - seam * 0.12 - cr * 0.1 - pits * 0.05

      const pixel = index * 4
      writeRgba(
        albedo,

        pixel,

        Math.round(clamp(r, 0, 1) * 255),

        Math.round(clamp(gg, 0, 1) * 255),

        Math.round(clamp(b, 0, 1) * 255),
      )

      const roughness = clamp(
        0.78 +
          0.14 * n2 -
          stain * 0.12 +
          dirt * 0.08 +
          pits * 0.1 -
          salt * 0.06,
        0,
        1,
      )
      const roughByte = Math.round(roughness * 255)
      writeGray(rough, pixel, roughByte)
    }
  }

  return {
    map: dataToTexture(albedo, size, THREE.SRGBColorSpace),
    roughnessMap: dataToTexture(rough, size, THREE.NoColorSpace),
    normalMap: dataToTexture(
      heightToNormalData(height, size, 3.6, true),
      size,
      THREE.NoColorSpace,
    ),
  }
}

export const slab = defineTexture({ ...textures.slab, create })

export default textures.slab
