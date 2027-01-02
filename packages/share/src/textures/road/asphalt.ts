import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp, lerp, smoothstep } from '../../lib/math'
import { createFbm, makeRng } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
} from '../../lib/textures/surface'

const _chipPlan = new Map<number, Float32Array>()

function chipPlan(cells: number, seed: number): Float32Array {
  const k = cells * 1000003 + seed * 7919
  let p = _chipPlan.get(k)
  if (!p) {
    const r = makeRng((seed ^ 0x9e3779b9) >>> 0)
    p = new Float32Array(cells * cells * 4)
    for (let i = 0; i < p.length; i += 4) {
      p[i] = r()
      p[i + 1] = r()
      p[i + 2] = r()
      const rad = 0.55 + 1.1 * r() * r()
      p[i + 3] = 1 / (rad * rad)
    }
    _chipPlan.set(k, p)
  }
  return p
}

function chipAt(
  pts: Float32Array,
  cells: number,
  x: number,
  y: number,
  out: Float32Array,
): void {
  const cx = Math.floor(x * cells)
  const cy = Math.floor(y * cells)
  let best = 1e9
  let bi = 2
  for (let dy = -1; dy <= 1; dy++) {
    let gy = cy + dy
    if (gy < 0) gy += cells
    else if (gy === cells) gy = 0
    const row = gy * cells
    for (let dx = -1; dx <= 1; dx++) {
      let gx = cx + dx
      if (gx < 0) gx += cells
      else if (gx === cells) gx = 0
      const i = (row + gx) * 4
      const px = (cx + dx + pts[i]) / cells - x
      const py = (cy + dy + pts[i + 1]) / cells - y
      const d = (px * px + py * py) * pts[i + 3]
      if (d < best) {
        best = d
        bi = i + 2
      }
    }
  }
  out[0] = Math.min(1, Math.sqrt(best) * cells)
  out[1] = pts[bi]
}

const _chipA = new Float32Array(2)
const _chipB = new Float32Array(2)

export interface AsphaltOptions extends CachedSurfaceOptions {
  wear?: number
  coarse?: number
}

/**
 * Race-surface asphalt. 4 m of world per tile. FOUR THINGS ARE CALIBRATED
 * HERE — leave them alone unless you have measured a real surface course.
 *
 * 1. AGGREGATE SIZE. Chip pitch is `4 / (143 * coarse)`; `coarse: 2.1` lands
 *    on 300 cells = 13 mm (SMA 0/11) plus a finer 8 mm layer at 485 cells.
 * 2. ALBEDO IS BIMODAL, NOT A RAMP. `chipTone` draws each chip from a two-lobe
 *    distribution over 0.07..0.29 (dark basalt / light quartzite in near-black
 *    bitumen). Unlike relief that survives minification: mip level n averages
 *    a random subset of chips, so the variance falls as 1/N, not to a constant.
 * 3. NO LOW-FREQUENCY CONTENT IN THE TILE — anything below ~1/4 of the tile is
 *    a repeating 4 m blob, which reads as a tiling seam. Macro tone, patches,
 *    tar seams and the racing line live in WORLD space.
 * 4. NORMAL STRENGTH. The Sobel returns `8 * dh/dtexel`, so a PHYSICAL slope
 *    needs `strength = H * size / (8 * worldSize)`. ~4 mm of relief gives 0.128
 *    at 1024 px; 0.30 is a deliberate 2.3x exaggeration so chips still read
 *    under a flat sky.
 *
 * No tar seams: isotropic ridged noise makes wandering closed loops, and a crack
 * seal is a nearly straight line.
 */
function bake(size: number, wear: number, coarse: number) {
  const cells = Math.max(8, Math.round(143 * coarse)) // 13 mm
  const cellsF = Math.max(10, Math.round(cells * 1.618)) // 8 mm, incommensurate
  const pCoarse = chipPlan(cells, 11)
  const pFine = chipPlan(cellsF, 29)
  const gritAt = createFbm({ freq: 190, octaves: 3, seed: 41 })
  const layAt = createFbm({ freq: 26, octaves: 2, seed: 67 })
  const bindAt = createFbm({ freq: 46, octaves: 3, seed: 91 })

  const chipTone = (tn: number): number =>
    tn < 0.44
      ? 0.075 + tn * 0.08 // 0.075..0.110  basalt
      : 0.115 + (tn - 0.44) * 0.12 // 0.115..0.182  quartzite

  return bakeSurfacePixels(size, 0.16 * (size / 1024), 4, (u, v, t) => {
    chipAt(pCoarse, cells, u, v, _chipA)
    const dC = _chipA[0]
    const toneC = _chipA[1]
    chipAt(pFine, cellsF, u, v, _chipB)
    const dF = _chipB[0]
    const toneF = _chipB[1]

    const grit = gritAt(u, v)
    // Bitumen-rich vs stone-rich pockets: 9 cm scale, above the chip pitch.
    const bind = bindAt(u, v)
    const lay = layAt(u, v * 0.09)

    const topC = smoothstep(0.94, 0.42, dC)
    const topF = smoothstep(0.97, 0.52, dF) * (1 - topC * 0.85)

    const matrix = 0.058 + bind * 0.03 + grit * 0.02

    let l = matrix
    let h = 0.06 + grit * 0.1 + bind * 0.08
    l = lerp(l, chipTone(toneF), topF)
    h = lerp(h, 0.4 + toneF * 0.14, topF)
    l = lerp(l, chipTone(toneC), topC)
    h = lerp(h, 0.66 + toneC * 0.26, topC)

    l *= 1 + wear * 0.3 * Math.max(topC, topF)
    l += (lay - 0.5) * 0.012

    const warm = clamp((l - 0.075) * 4.2, 0, 1)
    t.r = l * (0.98 + warm * 0.05)
    t.g = l
    t.b = l * (1.09 - warm * 0.09)

    t.h = clamp(h + (lay - 0.5) * 0.05, 0, 1)
    t.ao = 1 - (1 - Math.max(topC, topF * 0.7)) * 0.34
    t.rough = clamp(
      0.86 - topC * (0.14 + toneC * 0.18) - topF * 0.08 - wear * 0.05 * topC,
      0.42,
      0.95,
    )
    t.metal = 0
  })
}

export const asphalt = defineSurfaceTexture(
  textures.asphalt,
  (options: AsphaltOptions = {}) => {
    const { size = 1024, wear = 0.45, coarse = 1 } = options
    return {
      key: options.key ?? `asphalt:${size}:${wear}:${coarse}`,
      bake: () => bake(size, wear, coarse),
    }
  },
)

export default textures.asphalt
