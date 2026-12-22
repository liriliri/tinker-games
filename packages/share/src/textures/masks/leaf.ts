import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { TextureOptions } from '../types'
import * as THREE from 'three'
import { clamp, fbm, smoothstep } from '../../lib/math'
import { dataToTexture } from '../../lib/textures/texture'

/** Jagged leaf-cluster mask (Three.js alphaMap reads the green channel). */
function create({ size = 128 }: TextureOptions = {}) {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4
      const u = (x + 0.5) / size
      const v = (y + 0.5) / size
      const dx = u - 0.5
      const dy = v - 0.5
      const ang = Math.atan2(dy, dx)
      const dist = Math.sqrt(dx * dx + dy * dy) * 2
      const blotch = fbm(u * 5, v * 5, 81, 4)
      const edge =
        0.7 +
        0.14 * Math.sin(ang * 5 + blotch * 2) +
        0.08 * Math.sin(ang * 11) +
        (blotch - 0.5) * 0.18
      const alpha = smoothstep(edge + 0.1, edge - 0.06, dist)
      const g = clamp(alpha * 255, 0, 255)
      data[i] = g
      data[i + 1] = g
      data[i + 2] = g
      data[i + 3] = 255
    }
  }
  return dataToTexture(data, size, THREE.NoColorSpace)
}

export const leaf = defineTexture({ ...textures.leaf, create })

export default textures.leaf
