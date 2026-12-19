import { defineTexture } from '../defineTexture'
import textures from './textures'
import type { CachedSurfaceOptions } from '../types'
import { clamp, lerp, smoothstep } from '../../lib/math'
import { seamlessFbm } from '../share/noise'
import {
  bakeSurface,
  cached,
  type MaterialMaps,
  type RGB,
} from '../share/surface'

export interface PaintedLineOptions extends CachedSurfaceOptions {
  colour?: RGB
  wear?: number
  edgeDirt?: number
}

/**
 * Painted track line — worn white paint over asphalt. 2 m tile, U ACROSS the
 * stripe (u = 0 and u = 1 are the two paint edges).
 *
 * Paint on open-textured asphalt never has a clean edge: the last 1–2 cm is a
 * broken fringe where the bead caught the tops of the chippings, and dirt
 * collects there. `edgeDirt` renders that fringe.
 */
function create(options: PaintedLineOptions = {}): MaterialMaps {
  const {
    size = 256,
    colour = [0.92, 0.92, 0.9],
    wear = 0.35,
    edgeDirt = 1,
  } = options
  return cached(
    options.key ?? `line:${size}:${colour.join()}:${wear}:${edgeDirt}`,
    () =>
      bakeSurface(size, 0.8, 2, (u, v, t) => {
        const chip = seamlessFbm(u, v, { freq: 40, octaves: 4, seed: 137 })
        const grit = seamlessFbm(u, v, { freq: 200, octaves: 2, seed: 151 })
        const fray = seamlessFbm(u, v, { freq: 90, octaves: 3, seed: 163 })
        const worn = smoothstep(0.45, 0.8, chip) * wear
        const rim = smoothstep(0.4, 0.5, Math.abs(u - 0.5))
        const dirt = clamp(edgeDirt * rim * (0.45 + fray * 0.85), 0, 1)
        const l = (1 - worn * 0.65) * (0.94 + grit * 0.1)
        const asph = 0.115
        t.r = lerp(colour[0] * l, asph * 1.02, dirt)
        t.g = lerp(colour[1] * l, asph, dirt)
        t.b = lerp(colour[2] * l, asph * 1.06, dirt)
        t.h = (0.6 - worn * 0.4 + grit * 0.1) * (1 - dirt * 0.8)
        t.ao = 1 - worn * 0.2 - dirt * 0.25
        t.rough = clamp(0.55 + worn * 0.35 + grit * 0.08 + dirt * 0.3, 0.3, 1)
        t.metal = 0
      }),
  )
}

export const paintedLine = defineTexture({ ...textures.paintedLine, create })

export default textures.paintedLine
