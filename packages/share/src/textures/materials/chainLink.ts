import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { clamp } from '../../lib/math'
/**
 * Debris-fence mesh. One tile = 0.8 m of real fence, so a 512 tile puts the
 * 50 mm chain-link aperture at 32 px. The wire is DARK: galvanised steel at
 * 12 % screen coverage is a grey haze, never a white grid.
 */
function create() {
  const S = 512
  const px = new Uint8Array(S * S * 4)
  const CELL = 32 // 50 mm aperture
  const wire = 1.45 // 4 mm wire
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4
      const a1 = (x + y) % CELL,
        a2 = (x - y + S * 2) % CELL
      const d1 = Math.min(a1, CELL - a1)
      const d2 = Math.min(a2, CELL - a2)
      const m1 = clamp(wire - d1 + 0.5, 0, 1)
      const m2 = clamp(wire - d2 + 0.5, 0, 1)
      const over = (x + y) % (CELL * 2) < CELL ? 1 : 0
      // NO TENSION CABLE IN THE TILE. A 6 mm cable baked at every half tile
      const a = Math.max(m1, m2)
      const lit = over ? (m1 > m2 ? 1.0 : 0.62) : m2 > m1 ? 1.0 : 0.62
      px[i] = 118 * lit
      px[i + 1] = 124 * lit
      px[i + 2] = 130 * lit
      px[i + 3] = Math.round(clamp(a, 0, 1) * 255)
    }
  }
  const t = new THREE.DataTexture(px, S, S, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 16
  t.needsUpdate = true
  return t
}

export const chainLink = defineTexture({ ...textures.chainLink, create })
export default textures.chainLink
