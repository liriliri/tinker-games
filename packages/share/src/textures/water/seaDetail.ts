import * as THREE from 'three'
import { dataTexture, toByte } from '../../lib/textures/dataTexture'
import { createFbm, makeRng } from '../../lib/textures/noise'
import { defineTexture, type TextureOptions } from '../defineTexture'
import textures from './textures'

// Integer frequencies close exactly at the tile boundary. A cosine table
// keeps the inner loop free of trigonometry even on the main-thread fallback.
function spectrum(size: number) {
  const rng = makeRng(34)
  const cosine = new Float32Array(size)
  for (let i = 0; i < size; i++) cosine[i] = Math.cos((2 * Math.PI * i) / size)
  const dx = new Float32Array(size * size)
  const dz = new Float32Array(size * size)
  for (const frequency of [9, 16, 28, 48, 80, 126]) {
    if (frequency >= size / 2) break
    const amplitude = 0.026 * (9 / frequency) ** 0.22
    for (let wave = 0; wave < 16; wave++) {
      const angle = rng.range(0, Math.PI * 2)
      const kx = Math.round(Math.cos(angle) * frequency * 0.64)
      const kz = Math.round(Math.sin(angle) * frequency)
      const offset = rng.int(0, size - 1)
      const ax = (kx * amplitude) / frequency
      const az = (kz * amplitude) / frequency
      for (let y = 0; y < size; y++) {
        let phase = (((offset + y * kz) % size) + size) % size
        for (let x = 0; x < size; x++) {
          const i = y * size + x
          dx[i] += cosine[phase] * ax
          dz[i] += cosine[phase] * az
          phase += kx
          if (phase < 0) phase += size
          if (phase >= size) phase -= size
        }
      }
    }
  }
  return { dx, dz }
}

// RG = wave slopes, B = focused light, A = foam coverage.
function create({ size = 512 }: TextureOptions = {}) {
  const { dx, dz } = spectrum(size)
  const warpX = createFbm({ freq: 7, octaves: 3, seed: 54 })
  const warpZ = createFbm({ freq: 7, octaves: 3, seed: 97 })
  const foam = createFbm({ freq: 31, octaves: 4, gain: 0.76, seed: 18 })
  const light = createFbm({ freq: 18, octaves: 2, seed: 32 })
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / size
    const z = Math.floor(i / size) / size
    const u = x + warpX(x, z) * 0.065
    const v = z + warpZ(x, z) * 0.065
    const ridge = Math.abs(light(u, v) - 0.5)
    pixels[4 * i] = toByte(0.5 + dx[i])
    pixels[4 * i + 1] = toByte(0.5 + dz[i])
    pixels[4 * i + 2] = toByte(0.13 + 0.84 / (1 + 600 * ridge * ridge))
    pixels[4 * i + 3] = toByte(0.5 + (foam(u, v) - 0.5) * 2.1)
  }
  const map = dataTexture(pixels, size, size, THREE.NoColorSpace)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = 1
  return map
}

export const seaDetail = defineTexture({ ...textures.seaDetail, create })
export default textures.seaDetail
