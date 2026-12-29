/** Positions, widths, gradients and nearest-point queries over the samples. */
import * as THREE from 'three'
import { lerp } from 'tinker-share/lib/math'
import type { DrsZone, GridSlot, NearestResult, Sample } from './types'
import type { Circuit } from '.'
import { emptySample } from './sample'

function sampleDist2(samples: Sample[], i: number, p: THREE.Vector3): number {
  const q = samples[i].position
  return (q.x - p.x) ** 2 + (q.z - p.z) ** 2
}

function closestSample(
  samples: Sample[],
  start: number,
  count: number,
  p: THREE.Vector3,
): number {
  const n = samples.length
  const from = ((start % n) + n) % n
  let best = from
  let bestD = Infinity
  for (let k = 0; k < count; k++) {
    const i = (from + k) % n
    const dd = sampleDist2(samples, i, p)
    if (dd < bestD) {
      bestD = dd
      best = i
    }
  }
  return best
}

const samplesByX = new WeakMap<Sample[], number[]>()

function closestSampleInTrack(samples: Sample[], p: THREE.Vector3): number {
  let sorted = samplesByX.get(samples)
  if (!sorted) {
    sorted = samples.map((_, i) => i)
    sorted.sort((a, b) => samples[a].position.x - samples[b].position.x)
    samplesByX.set(samples, sorted)
  }

  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (samples[sorted[mid]].position.x < p.x) lo = mid + 1
    else hi = mid
  }

  let left = lo - 1
  let right = lo
  let best = 0
  let bestD = Infinity
  // Visit samples in order of X distance. Once that distance alone exceeds
  // the best XZ distance, neither side can contain a closer sample.
  while (left >= 0 || right < sorted.length) {
    const dxLeft = left >= 0 ? p.x - samples[sorted[left]].position.x : Infinity
    const dxRight =
      right < sorted.length ? samples[sorted[right]].position.x - p.x : Infinity
    const dx = Math.min(dxLeft, dxRight)
    if (dx * dx > bestD) break
    const i = dxLeft <= dxRight ? sorted[left--] : sorted[right++]
    const distance = sampleDist2(samples, i, p)
    if (distance < bestD || (distance === bestD && i < best)) {
      bestD = distance
      best = i
    }
  }
  return best
}

export const circuitQueryPart = {
  /** Wrap arc length into [0, length). */

  /** Nearest stored sample, without interpolation. */

  sampleIndex(this: Circuit, s: number): number {
    return Math.floor(this.wrapS(s) / this.step) % this.samples.length
  },
  /** Interpolated sample at arc length `s`, written into `out` when supplied. */

  sampleAt(this: Circuit, s: number, out?: Sample): Sample {
    const n = this.samples.length
    const w = this.wrapS(s)
    const f = w / this.step
    const i = Math.floor(f) % n
    const t = f - Math.floor(f)
    const a = this.samples[i],
      b = this.samples[(i + 1) % n]
    const o: Sample = out ?? emptySample()
    o.s = w
    o.position.copy(a.position).lerp(b.position, t)
    o.tangent.copy(a.tangent).lerp(b.tangent, t).normalize()
    o.right.copy(a.right).lerp(b.right, t).normalize()
    o.up.copy(a.up).lerp(b.up, t).normalize()
    o.curvature = lerp(a.curvature, b.curvature, t)
    o.banking = lerp(a.banking, b.banking, t)
    o.racing = lerp(a.racing, b.racing, t)
    o.width = lerp(a.width, b.width, t)
    o.corner = a.corner
    return o
  },
  /** World point at (arc length, lateral offset, height above the surface). */

  pointAt(
    this: Circuit,
    s: number,
    lateral = 0,
    lift = 0,
    out = new THREE.Vector3(),
  ): THREE.Vector3 {
    const sm = this.sampleAt(s)
    out
      .copy(sm.position)
      .addScaledVector(sm.right, lateral)
      .addScaledVector(sm.up, lift)
    out.y += this._crossSlope(sm, lateral)
    return out
  },
  curvatureAt(this: Circuit, s: number): number {
    return this.sampleAt(s).curvature
  },
  racingLineOffset(this: Circuit, s: number): number {
    return this.sampleAt(s).racing
  },
  /**
   * Project a world position onto the track; `hintS` restricts the search to
   * samples around the previous arc length, making it O(1).
   */

  nearest(this: Circuit, p: THREE.Vector3, hintS?: number): NearestResult {
    let bestI = 0

    if (hintS !== undefined) {
      const centre = this.sampleIndex(hintS)
      const span = 40 // +-80 m
      bestI = closestSample(this.samples, centre - span, span * 2 + 1, p)
    } else {
      const cx = Math.floor(p.x / this._cell),
        cz = Math.floor(p.z / this._cell)
      let found = false
      let bestD = Infinity
      for (let r = 0; r <= 4 && !found; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (r > 0 && Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
            const arr = this._grid.get(`${cx + dx},${cz + dz}`)
            if (!arr) continue
            for (const i of arr) {
              const dd = sampleDist2(this.samples, i, p)
              if (dd < bestD) {
                bestD = dd
                bestI = i
                found = true
              }
            }
          }
        }
      }
      if (!found) bestI = closestSampleInTrack(this.samples, p)
    }

    // Refine within the segment for a continuous s.
    const sm = this.samples[bestI]
    const d = _v.subVectors(p, sm.position)
    const along = d.dot(sm.tangent)
    const lateral = d.dot(sm.right)
    const s = this.wrapS(sm.s + along)
    const surface = this.pointAt(s, lateral, 0, _p)
    return {
      s,
      lateral,
      height: p.y - surface.y,
      surfaceY: surface.y,
      sample: sm,
    }
  },
  sectorOf(this: Circuit, s: number): number {
    const w = this.wrapS(s)
    if (w < this.sectorStarts[1]) return 0
    if (w < this.sectorStarts[2]) return 1
    return 2
  },
  /** Is DRS permitted at this point for a car within a second of the one ahead? */

  drsZoneAt(this: Circuit, s: number): DrsZone | null {
    const w = this.wrapS(s)
    for (const z of this.drsZones) {
      if (
        z.startS < z.endS
          ? w >= z.startS && w <= z.endS
          : w >= z.startS || w <= z.endS
      )
        return z
    }
    return null
  },
  /** Starting grid slot `i` (0 = pole). Staggered, 8.4 m apart, alternating sides. */

  gridSlot(this: Circuit, i: number): GridSlot {
    const side = i % 2 === 0 ? -1 : 1
    const s = this.wrapS(-18 - i * 8.4)
    const lateral = side * 3.0
    const sm = this.sampleAt(s)
    return {
      s,
      lateral,
      position: this.pointAt(s, lateral, 0),
      heading: Math.atan2(-sm.tangent.x, -sm.tangent.z),
      tangent: sm.tangent.clone(),
    }
  },
  /** Sample the surface height under an arbitrary world XZ (for terrain blend). */

  surfaceHeightAt(this: Circuit, x: number, z: number): number {
    return this.nearest(_q.set(x, 0, z)).surfaceY
  },
}
// Module-level scratch: the per-frame query path must not allocate.
const _v = new THREE.Vector3()
const _p = new THREE.Vector3()
const _q = new THREE.Vector3()
