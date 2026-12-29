import { fbm, clamp } from 'tinker-share/lib/math'
import { hashSeed } from 'tinker-share/lib/textures/noise'

const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

export function createDensityFields(trackSeed: number) {
  const densitySeed = hashSeed('forest-density', trackSeed)
  const clearingSeed = hashSeed('forest-clearings', trackSeed)
  const townSeed = hashSeed('settlement-density', trackSeed)

  /**
   * World-space forest density in [0.05, 1]. Low-frequency fractal noise gives
   * thick forest blocks and thin stretches; a second, higher-frequency noise
   * carves irregular clearings out of them. Being a function of position (not of
   * distance along the lap) it never repeats and has no visible rows.
   */
  function forestDensity(x: number, z: number): number {
    const block = fbm(x / 260, z / 260, densitySeed, 3)
    const clearing = fbm(x / 95, z / 95, clearingSeed, 2)
    const d =
      smooth(0.38, 0.68, block) * (1 - 0.85 * smooth(0.6, 0.74, clearing))
    return 0.05 + 0.95 * d
  }

  /**
   * World-space settlement density in [floor, 1]: buildings gather into
   * villages and small towns separated by open country.
   */
  function townDensity(x: number, z: number, floor = 0.04): number {
    const d = smooth(0.46, 0.7, fbm(x / 380, z / 380, townSeed, 3))
    return floor + (1 - floor) * d
  }

  return { forestDensity, townDensity }
}

interface Disc {
  x: number
  z: number
  r: number
}

/**
 * Spatial hash for variable-radius Poisson-disc rejection: a candidate is
 * accepted only when it keeps at least the larger of the two local radii from
 * every earlier point.
 */
export class DiscGrid {
  private readonly cells = new Map<number, Disc[]>()
  constructor(private readonly cell: number) {}

  private key(ix: number, iz: number) {
    return ix * 73856093 + iz * 19349663
  }

  fits(x: number, z: number, r: number) {
    const ix = Math.floor(x / this.cell)
    const iz = Math.floor(z / this.cell)
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(this.key(ix + dx, iz + dz))
        if (!list) continue
        for (const p of list) {
          const min = Math.max(r, p.r)
          if ((p.x - x) ** 2 + (p.z - z) ** 2 < min * min) return false
        }
      }
    return true
  }

  add(x: number, z: number, r: number) {
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))
    const list = this.cells.get(k)
    if (list) list.push({ x, z, r })
    else this.cells.set(k, [{ x, z, r }])
  }
}
