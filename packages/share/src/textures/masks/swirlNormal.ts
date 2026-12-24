import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { clamp } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import { dataTexture, toByte } from '../../lib/textures/dataTexture'
/** Swirl normal + radial mask for the refraction pool. RG = xy gradient, A = mask. */
function createNormal(size = 128): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4)
  const heightAt = createFbm({ freq: 4, octaves: 4, seed: 77 })
  // Sample once: the gradient reads four neighbours.
  const heights = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = heightAt(x / size, y / size)
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5,
        v = (y + 0.5) / size - 0.5
      const row = y * size
      const up = ((y + 1) % size) * size
      const down = ((y + size - 1) % size) * size
      const gx =
        heights[row + ((x + 1) % size)] - heights[row + ((x + size - 1) % size)]
      const gy = heights[up + x] - heights[down + x]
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
