/**
 * The sampling API: positions, widths, gradients, surfaces and nearest-point queries.
 */
import * as THREE from 'three'
import { lerp } from 'tinker-share/lib/math'
import { VERGE } from './circuitLayout'
import type {
  CornerInfo,
  DrsZone,
  GridSlot,
  NearestResult,
  Sample,
  SurfaceProbe,
} from './circuitTypes'
import type { Circuit } from './circuit'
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
    const o: Sample = out ?? {
      s: 0,
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      curvature: 0,
      banking: 0,
      racing: 0,
      width: 0,
      corner: -1,
    }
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
  frameAt(this: Circuit, s: number): Sample {
    return this.sampleAt(s)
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
  racingLinePoint(
    this: Circuit,
    s: number,
    lift = 0,
    out = new THREE.Vector3(),
  ): THREE.Vector3 {
    const sm = this.sampleAt(s)
    return this.pointAt(s, sm.racing, lift, out)
  },
  /** Half-width of the racing surface at `s`, metres. */

  widthAt(this: Circuit, s: number): number {
    return this.sampleAt(s).width
  },
  /** Centreline elevation at `s`, metres. */

  elevationAt(this: Circuit, s: number): number {
    return this.sampleAt(s).position.y
  },
  /** Longitudinal gradient at `s` (rise over run; +ve = uphill). */

  gradientAt(this: Circuit, s: number): number {
    const t = this.sampleAt(s).tangent
    return t.y / Math.max(1e-4, Math.hypot(t.x, t.z))
  },
  /** 0..1 braking demand at `s` from the quasi-static speed profile. */

  brakingAt(this: Circuit, s: number): number {
    return this.brakeProfile ? this.brakeProfile[this.sampleIndex(s)] : 0
  },
  /** Reference speed at `s`, m/s (the line an ideal car would run). */

  speedAt(this: Circuit, s: number): number {
    return this.speedProfile ? this.speedProfile[this.sampleIndex(s)] : 80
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
  /** The next corner at or after `s`. */

  nextCorner(this: Circuit, s: number): CornerInfo | null {
    const w = this.wrapS(s)
    let best: CornerInfo | null = null,
      bestD = Infinity
    for (const c of this.corners) {
      const d = this.wrapS(c.sIn - w)
      if (d < bestD) {
        bestD = d
        best = c
      }
    }
    return best
  },
  /**
   * Project a world position onto the track.
   * @param {THREE.Vector3} p
   * @param {number} [hintS] previous s — makes the search O(1)
   */

  nearest(this: Circuit, p: THREE.Vector3, hintS?: number): NearestResult {
    const n = this.samples.length
    let bestI = 0,
      bestD = Infinity

    if (hintS !== undefined) {
      const centre = this.sampleIndex(hintS)
      const span = 40 // +-80 m
      for (let d = -span; d <= span; d++) {
        const i = (centre + d + n) % n
        const q = this.samples[i].position
        const dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
        if (dd < bestD) {
          bestD = dd
          bestI = i
        }
      }
    } else {
      const cx = Math.floor(p.x / this._cell),
        cz = Math.floor(p.z / this._cell)
      let found = false
      for (let r = 0; r <= 4 && !found; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (r > 0 && Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
            const arr = this._grid.get(`${cx + dx},${cz + dz}`)
            if (!arr) continue
            for (const i of arr) {
              const q = this.samples[i].position
              const dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
              if (dd < bestD) {
                bestD = dd
                bestI = i
                found = true
              }
            }
          }
        }
      }
      if (!found) {
        for (let i = 0; i < n; i++) {
          const q = this.samples[i].position
          const dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
          if (dd < bestD) {
            bestD = dd
            bestI = i
          }
        }
      }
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
  /** Starting grid slot `i` (0 = pole). Staggered, 8 m apart, alternating sides. */

  gridSlot(this: Circuit, i: number): GridSlot {
    const row = Math.floor(i / 2)
    const side = i % 2 === 0 ? -1 : 1
    const s = this.wrapS(-18 - row * 8.4)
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
