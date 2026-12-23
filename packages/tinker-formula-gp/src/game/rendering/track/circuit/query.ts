/**
 * The sampling API: positions, widths, gradients, surfaces and nearest-point queries.
 */
import * as THREE from 'three'
import { lerp } from 'tinker-share/lib/math'
import { VERGE } from './layout'
import type {
  CornerInfo,
  DrsZone,
  GridSlot,
  NearestResult,
  Sample,
  SurfaceProbe,
} from './types'
import type { Circuit } from '.'
import { emptySample } from './sample'

/** Squared XZ distance from `p` to the sample at `i`. */
function sampleDist2(samples: Sample[], i: number, p: THREE.Vector3): number {
  const q = samples[i].position
  return (q.x - p.x) ** 2 + (q.z - p.z) ** 2
}

/**
 * Index of the sample closest to `p` in the XZ plane, scanning `count`
 * samples from `start` and wrapping around the end of the track.
 */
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

export const circuitQueryPart = {
  /** Wrap an arc-length value into [0, length). */

  wrapS(this: Circuit, s: number): number {
    const L = this.length
    return ((s % L) + L) % L
  },
  /** Nearest stored sample (no interpolation). */

  sampleIndex(this: Circuit, s: number): number {
    return Math.floor(this.wrapS(s) / this.step) % this.samples.length
  },
  /**
   * Interpolated sample at arc length `s`.
   * @returns {{s:number, position:THREE.Vector3, tangent:THREE.Vector3, right:THREE.Vector3, up:THREE.Vector3, curvature:number, banking:number, racing:number, width:number}}
   */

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
   * What is under the wheels.
   * @returns {{type:string, grip:number, drag:number, rumble:number}}
   *   type is 'track' | 'kerb' | 'sausage' | 'verge' | 'runoff'
   */

  surfaceAt(this: Circuit, s: number, lateral: number): SurfaceProbe {
    const sm = this.sampleAt(s)
    const al = Math.abs(lateral)
    if (al <= sm.width) return { type: 'track', grip: 1, drag: 0, rumble: 0 }
    const corner = this.cornerAt(s, 40)
    const kerbSide = corner ? (lateral > 0 ? 1 : -1) : 0
    const onKerb = corner && al <= sm.width + 1.35
    if (onKerb) {
      const sausage =
        corner.sausage && kerbSide === -corner.side && al > sm.width + 0.9
      return sausage
        ? { type: 'sausage', grip: 0.55, drag: 0.3, rumble: 1.0 }
        : { type: 'kerb', grip: 0.88, drag: 0.05, rumble: 0.75 }
    }
    if (al <= this.halfWidth + VERGE)
      return { type: 'verge', grip: 0.94, drag: 0.02, rumble: 0.15 }
    return { type: 'runoff', grip: 0.72, drag: 0.1, rumble: 0.1 }
  },
  /** The corner whose arc contains `s`, within `slack` metres. */

  cornerAt(this: Circuit, s: number, slack = 0): CornerInfo | null {
    const w = this.wrapS(s)
    for (const c of this.corners) {
      const a = this.wrapS(c.sIn - slack)
      const b = this.wrapS(c.sOut + slack)
      if (a < b ? w >= a && w <= b : w >= a || w <= b) return c
    }
    return null
  },
  /**
   * Project a world position onto the track.
   * @param {THREE.Vector3} p
   * @param {number} [hintS] previous s — makes the search O(1)
   */

  nearest(this: Circuit, p: THREE.Vector3, hintS?: number): NearestResult {
    const n = this.samples.length
    let bestI = 0

    if (hintS !== undefined) {
      // A hint makes the search O(1): only the samples around the previous
      // position are candidates.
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
      // The grid holds nothing near: fall back to every sample.
      if (!found) bestI = closestSample(this.samples, 0, n, p)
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
  /** True if a lateral offset is on the racing surface (excluding kerbs). */

  onTrack(this: Circuit, lateral: number, s?: number): boolean {
    const hw = s === undefined ? this.halfWidth : this.sampleAt(s).width
    return Math.abs(lateral) <= hw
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
// Module-level scratch — never allocate inside the per-frame query path.
const _v = new THREE.Vector3()
const _p = new THREE.Vector3()
const _q = new THREE.Vector3()
