import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng } from '../../lib/textures/noise'
import { toByte } from '../../lib/textures/texture'
interface LensBlob {
  x: number
  y: number
  rx: number
  ry: number
  a: number
  w: number
}

interface LensSpeck {
  x: number
  y: number
  r: number
  w: number
}

/** Procedural lens-dirt: a few greasy smudges plus dust specks. */
function makeLensDirt(size = 256): THREE.DataTexture {
  const rng = makeRng(0x0d1a7)
  const data = new Uint8Array(size * size * 4)
  const blobs: LensBlob[] = []
  for (let i = 0; i < 26; i++) {
    blobs.push({
      x: rng(),
      y: rng(),
      rx: 0.02 + rng() * 0.13,
      ry: 0.02 + rng() * 0.09,
      a: rng() * Math.PI,
      w: 0.25 + rng() * 0.75,
    })
  }
  const specks: LensSpeck[] = []
  for (let i = 0; i < 300; i++) {
    specks.push({
      x: rng(),
      y: rng(),
      r: 0.0015 + rng() * 0.006,
      w: 0.3 + rng() * 0.7,
    })
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size
      let acc = 0
      for (const b of blobs) {
        const dx = u - b.x,
          dy = v - b.y
        const c = Math.cos(b.a),
          s = Math.sin(b.a)
        const px = (dx * c + dy * s) / b.rx,
          py = (-dx * s + dy * c) / b.ry
        const d = px * px + py * py
        if (d < 1) acc += (1 - d) * (1 - d) * b.w * 0.5
      }
      for (const p of specks) {
        const dx = u - p.x,
          dy = v - p.y
        const d = Math.sqrt(dx * dx + dy * dy) / p.r
        if (d < 1) acc += (1 - d) * p.w
      }
      // Edges of a lens are always dirtier than the middle.
      const r2 = (u - 0.5) ** 2 + (v - 0.5) ** 2
      acc *= 0.45 + r2 * 2.6
      const c = Math.min(1, acc)
      const i4 = (y * size + x) * 4
      data[i4] = toByte(c)
      data[i4 + 1] = toByte(c * 0.94)
      data[i4 + 2] = toByte(c * 0.86)
      data[i4 + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

export const lensDirt = defineTexture({
  ...textures.lensDirt,
  create: (options: { size?: number } = {}) => makeLensDirt(options.size),
})
export default textures.lensDirt
