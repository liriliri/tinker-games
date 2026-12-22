import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { clamp } from '../../lib/math'
import { seamlessFbm } from '../../lib/textures/noise'
import { dataTexture, toByte } from '../../lib/textures/dataTexture'
/** Swirl normal + radial mask for the refraction pool. RG = xy gradient, A = mask. */
function createNormal(size = 128): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4)
  const h = (x: number, y: number): number =>
    seamlessFbm(x / size, y / size, { freq: 4, octaves: 4, seed: 77 })
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5,
        v = (y + 0.5) / size - 0.5
      const gx = h(x + 1, y) - h(x - 1, y)
      const gy = h(x, y + 1) - h(x, y - 1)
      const r = Math.hypot(u, v) * 2
      const mask = Math.pow(clamp(1 - r, 0, 1), 1.5)
      const i = (y * size + x) * 4
      px[i] = toByte(0.5 + gx * 3.5)
      px[i + 1] = toByte(0.5 + gy * 3.5)
      px[i + 2] = 128
      px[i + 3] = toByte(mask)
    }
  }
  return dataTexture(px, size, size, THREE.NoColorSpace)
}

export const swirlNormal = defineTexture({
  ...textures.swirlNormal,
  create: (options: { size?: number } = {}) => createNormal(options.size),
})
export default textures.swirlNormal
