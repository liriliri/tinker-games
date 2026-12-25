import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed, createFbm } from '../../lib/textures/noise'
import { dataTexture, toByte } from '../../lib/textures/dataTexture'

interface SmokeLobe {
  x: number
  y: number
  r: number
  w: number
}

/** 2x2 atlas of four smoke puffs. Alpha is the density; RED carries a smoothed thickness for self-shadowing. */
function smokePuffAtlas(cell = 256): THREE.DataTexture {
  const size = cell * 2
  const px = new Uint8Array(size * size * 4)
  const rng = makeRng(hashSeed('fx/smokePuff'))
  const cells: Array<{ lobes: SmokeLobe[]; seed: number }> = []
  for (let c = 0; c < 4; c++) {
    const lobes: SmokeLobe[] = []
    const n = 4 + ((rng() * 3) | 0)
    for (let i = 0; i < n; i++) {
      lobes.push({
        x: (rng() - 0.5) * 0.42,
        y: (rng() - 0.5) * 0.42,
        r: 0.3 + rng() * 0.26,
        w: 0.55 + rng() * 0.45,
      })
    }
    cells.push({ lobes, seed: 100 + c * 37 })
  }

  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const c = cells[cy * 2 + cx]
      const n1At = createFbm({ freq: 4, octaves: 4, seed: c.seed })
      const n2At = createFbm({ freq: 11, octaves: 4, seed: c.seed + 11 })
      const n3At = createFbm({ freq: 27, octaves: 3, seed: c.seed + 23 })
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const u = (x + 0.5) / cell - 0.5
          const v = (y + 0.5) / cell - 0.5
          let d = 0
          for (const l of c.lobes) {
            const dr = Math.hypot(u - l.x, v - l.y) / l.r
            d += Math.max(0, 1 - dr * dr) * l.w
          }
          d = Math.min(1, d * 0.85)
          const n1 = n1At(x / cell, y / cell)
          const n2 = n2At(x / cell + 0.31, y / cell + 0.17)
          const n3 = n3At(x / cell + 0.62, y / cell + 0.44)
          let a =
            d * (0.35 + 1.05 * n1) * (0.6 + 0.75 * n2) * (0.78 + 0.42 * n3)
          // Circular radial falloff so overlapping puffs never reveal square corners.
          const edge = Math.hypot(u, v) * 2
          const rim = Math.max(0, 1 - edge)
          a *= rim * rim * (3 - 2 * rim)
          // SOFT KNEE, NOT A CLAMP: `min(1, a * 1.5)` saturated everything but the rim
          // and the sprite read as a flat-topped disc. An exponential knee never reaches 1.
          a = 1 - Math.exp(-a * 1.9)
          const thick = Math.min(
            1,
            Math.pow(d, 0.75) * (0.55 + 0.75 * n1) * 1.25,
          )
          const i = ((cy * cell + y) * size + (cx * cell + x)) * 4
          px[i] = toByte(thick)
          px[i + 1] = toByte(0.5 + n1 * 0.5)
          px[i + 2] = toByte(n2)
          px[i + 3] = toByte(a)
        }
      }
    }
  }
  return dataTexture(px, size, size, THREE.NoColorSpace)
}

export const smokePuff = defineTexture({
  ...textures.smokePuff,
  create: (options: { size?: number } = {}) => smokePuffAtlas(options.size),
})
export default textures.smokePuff
