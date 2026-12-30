import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { clamp } from '../../lib/math'
import { dataTexture, toByte } from '../../lib/textures/dataTexture'
function debrisAtlas(cell = 64): THREE.DataTexture {
  const size = cell * 2
  const px = new Uint8Array(size * size * 4)
  const shape = (k: number, u: number, v: number): number => {
    const r = Math.hypot(u, v)
    if (k === 0) return r < 0.42 ? 1 : 0 // marble
    if (k === 1) {
      // angular stone
      const a = Math.atan2(v, u)
      const rr = 0.3 + 0.1 * Math.cos(a * 5 + 0.7) + 0.05 * Math.cos(a * 3)
      return r < rr ? 1 : 0
    }
    if (k === 2) {
      const t = (v + 0.42) / 0.84
      const bend = 0.19 * t * t - 0.055
      return t > 0 && t < 1 && Math.abs(u - bend) < 0.105 * (1 - t) ? 1 : 0
    }
    return Math.abs(u * 0.9 + v * 0.35) < 0.3 - Math.abs(v) * 0.5 &&
      Math.abs(v) < 0.4
      ? 1
      : 0 // shard
  }
  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const k = cy * 2 + cx
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const u = (x + 0.5) / cell - 0.5
          const v = (y + 0.5) / cell - 0.5
          let a = 0
          for (let sy = -1; sy <= 1; sy++) {
            for (let sx = -1; sx <= 1; sx++)
              a += shape(k, u + sx / (cell * 2.2), v + sy / (cell * 2.2))
          }
          a /= 9
          const lit = 0.55 + 0.45 * clamp(0.5 - v * 1.6, 0, 1)
          const i = ((cy * cell + y) * size + (cx * cell + x)) * 4
          px[i] = toByte(lit)
          px[i + 1] = toByte(lit)
          px[i + 2] = toByte(lit)
          px[i + 3] = toByte(a)
        }
      }
    }
  }
  return dataTexture(px, size, size, THREE.NoColorSpace)
}

export const debris = defineTexture({
  ...textures.debris,
  create: (options: { size?: number } = {}) => debrisAtlas(options.size),
})
export default textures.debris
