import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp, lerp, smoothstep } from '../../lib/math'
import { createFbm } from '../../lib/textures/noise'
import {
  bakeSurfacePixels,
  defineSurfaceTexture,
  type RGB,
} from '../../lib/textures/surface'

export interface KerbStripeOptions extends CachedSurfaceOptions {
  a?: RGB
  c?: RGB
  blocks?: number
  ribs?: number
  bands?: boolean
  ribCycles?: number
}

/**
 * Kerb surface. U runs ALONG the kerb, v across it. 4 m per tile.
 *
 * `bands: true` alternates the two colours every `4 / blocks` metres (sausage
 * kerbs). `bands: false` bakes a NEUTRAL cast-concrete surface and leaves the
 * red/white to vertex colour — the only way to get a hard paint edge, since a
 * texture band is mip-filtered into a 5 px gradient past ten metres.
 *
 * SERRATIONS: `ribCycles` transverse ribs per tile; 44 over 4 m = a 91 mm pitch
 * with ~12 mm of relief. The rib is a raised cosine (C1 everywhere) — a cusped
 * profile like `|sin(u·π·18)|^0.6` aliases into a diagonal lattice — and the
 * bake strength is the physical `H * size / (8 * worldSize)` for H = 20 mm.
 */
function surface(options: KerbStripeOptions = {}) {
  const {
    size = 512,
    a = [0.72, 0.1, 0.12],
    c = [0.9, 0.9, 0.88],
    blocks = 8,
    ribs = 1,
    bands = true,
    ribCycles = 44,
  } = options
  const key =
    options.key ??
    `kerb:${size}:${a.join()}:${c.join()}:${blocks}:${ribs}:${bands}:${ribCycles}`
  const grimeAt = createFbm({ freq: 12, octaves: 4, seed: 173 })
  const gritAt = createFbm({ freq: 46, octaves: 3, seed: 191 })
  const rubberAt = createFbm({ freq: 7, octaves: 3, seed: 199 })
  return {
    key,
    bake: () =>
      bakeSurfacePixels(size, (0.02 * size) / (8 * 4), 4, (u, v, t) => {
        const band = Math.floor(u * blocks)
        const red = (band & 1) === 0
        const col: RGB = bands ? (red ? a : c) : [1, 1, 1]
        const grime = grimeAt(u, v)
        // Grit frequency 46: 180 was a 2.8 px feature at 512 — pure Nyquist mush.
        const grit = gritAt(u, v)
        const rubberMark = smoothstep(0.55, 0.95, rubberAt(u * 0.7, v))
        const rib = ribs
          ? 0.5 - 0.5 * Math.cos(u * Math.PI * 2 * ribCycles)
          : 0.5
        // The casting's own arris: the outer 4 cm of the top face rolls off.
        const edge = smoothstep(0.0, 0.06, v) * smoothstep(0.0, 0.1, 1 - v)
        const base = bands ? 0.85 : 0.9
        let l = base + grit * 0.09 - grime * 0.16
        l *= lerp(1, 0.62, rubberMark * 0.8)
        t.r = col[0] * l
        t.g = col[1] * l
        t.b = col[2] * l
        t.h = rib * 0.62 * edge + edge * 0.26 + grit * 0.12
        t.ao = 0.72 + 0.28 * edge - rib * 0.1
        t.rough = clamp(0.62 + grime * 0.25 + rubberMark * 0.1, 0.35, 1)
        t.metal = 0
      }),
  }
}

export const kerbStripe = defineSurfaceTexture(textures.kerbStripe, surface)

export default textures.kerbStripe
