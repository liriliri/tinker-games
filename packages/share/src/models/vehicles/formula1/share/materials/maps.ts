import { assets } from '../assets'
import {
  brushedMetal,
  type BrushedMetalOptions,
} from '../../../../../textures/materials/brushedMetal'
import {
  cloneMaps,
  dataTexture,
  setRepeat,
  type MaterialMaps,
} from '../../../../../textures/share/surface'
import { sobelNormalBytes } from '../../../../../textures/share/texture'
import { seamlessFbm, makeRng } from '../../../../../textures/share/noise'
import * as THREE from 'three'

export function flakeNormalMap(): THREE.DataTexture {
  return assets.get('mat:flakeNormal', () => {
    const SIZE = 512
    const h = new Float32Array(SIZE * SIZE)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const u = x / SIZE,
          v = y / SIZE
        h[y * SIZE + x] =
          seamlessFbm(u, v, { freq: 6, octaves: 2, seed: 211 }) * 0.62 +
          seamlessFbm(u, v, { freq: 34, octaves: 2, seed: 907 }) * 0.3
      }
    }

    const rng = makeRng(0)
    const wrap = (a: number): number => ((a % SIZE) + SIZE) % SIZE
    const flakes = Math.round((SIZE * SIZE) / 110)
    for (let k = 0; k < flakes; k++) {
      const cx = Math.floor(rng() * SIZE),
        cy = Math.floor(rng() * SIZE)
      const a = (0.55 + rng() * 0.45) * 0.5
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          h[wrap(cy + dy) * SIZE + wrap(cx + dx)] += a * (dx || dy ? 0.4 : 1)
        }
      }
    }

    const t = dataTexture(
      sobelNormalBytes(h, SIZE, SIZE, 0.14),
      SIZE,
      THREE.NoColorSpace,
    )
    t.repeat.set(90, 32)
    return t
  })
}

export function flakeTiled(
  key: string,
  rx: number,
  ry: number,
): THREE.DataTexture {
  return assets.get(`mat:flakeNormal:${key}`, () => {
    const t = flakeNormalMap().clone()
    t.repeat.set(rx, ry)
    t.needsUpdate = true
    return t
  })
}

export function metalMaps(
  key: string,
  opts: BrushedMetalOptions,
  repeat: readonly [number, number],
): MaterialMaps {
  return assets.maps(`mat:metal:${key}`, () => {
    const m = cloneMaps(
      brushedMetal.create({ ...opts, key: `mat:metalSrc:${key}` }),
    )
    setRepeat(m, repeat[0], repeat[1])
    return m
  })
}

export function brushDirectionMap(): THREE.DataTexture {
  return assets.get('mat:brushDir', () => {
    const SIZE = 8
    const px = new Uint8Array(SIZE * SIZE * 4)
    for (let i = 0; i < SIZE * SIZE; i++) {
      px[i * 4] = 255
      px[i * 4 + 1] = 128
      px[i * 4 + 2] = 255
      px[i * 4 + 3] = 255
    }
    const t = dataTexture(px, SIZE, THREE.NoColorSpace)
    t.generateMipmaps = false
    t.minFilter = THREE.LinearFilter
    return t
  })
}
