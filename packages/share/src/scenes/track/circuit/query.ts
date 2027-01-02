/** Positions, widths, gradients and nearest-point queries over the samples. */
import * as THREE from 'three'
import { lerp } from 'tinker-share/lib/math'
import type { DrsZone, GridSlot, NearestResult, Sample } from './types'
import type { Circuit } from '.'
import { emptySample } from './sample'

function alongTrack(sm: Sample, p: THREE.Vector3): number {
  return (
    (p.x - sm.position.x) * sm.tangent.x + (p.z - sm.position.z) * sm.tangent.z
  )
}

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

// Consecutive samples form short stretches of road. For distant queries,
// reject whole stretches by their XZ bounds before testing individual points.
const BLOCK_SIZE = 32
const trackBlocks = new WeakMap<Sample[], THREE.Box2[]>()

function closestSampleInTrack(samples: Sample[], p: THREE.Vector3): number {
  let blocks = trackBlocks.get(samples)
  if (!blocks) {
    blocks = []
    const point = new THREE.Vector2()
    for (let i = 0; i < samples.length; i += BLOCK_SIZE) {
      const box = new THREE.Box2()
      for (let j = i; j < Math.min(i + BLOCK_SIZE, samples.length); j++) {
        const { x, z } = samples[j].position
        box.expandByPoint(point.set(x, z))
      }
      blocks.push(box)
    }
    trackBlocks.set(samples, blocks)
  }
  let best = 0
  let bestD = Infinity
  for (let b = 0; b < blocks.length; b++) {
    const { min, max } = blocks[b]
    const dx = Math.max(min.x - p.x, p.x - max.x, 0)
    const dz = Math.max(min.y - p.z, p.z - max.y, 0)
    if (dx * dx + dz * dz >= bestD) continue
    const end = Math.min((b + 1) * BLOCK_SIZE, samples.length)
    for (let i = b * BLOCK_SIZE; i < end; i++) {
      const distance = sampleDist2(samples, i, p)
      if (distance < bestD) {
        bestD = distance
        best = i
      }
    }
  }
  return best
}

// All points in a cell search the same first occupied ring. Keep its traversal
// order so that equidistant samples still resolve to the same road segment.
function nearbySamples(c: Circuit, cx: number, cz: number) {
  const direct = c._grid.get(cz)?.get(cx)
  if (direct) return direct
  const key = `${cx},${cz}`
  const cached = c._nearby.get(key)
  if (cached) return cached
  const indices: number[] = []
  for (let r = 1; r <= 4 && !indices.length; r++) {
    for (let dz = -r; dz <= r; dz++) {
      const row = c._grid.get(cz + dz)
      if (!row) continue
      // Only the top and bottom rows span the full ring.
      const stride = Math.abs(dz) === r ? 1 : 2 * r
      for (let dx = -r; dx <= r; dx += stride) {
        const bucket = row.get(cx + dx)
        if (bucket) indices.push(...bucket)
      }
    }
  }
  if (indices.length) c._nearby.set(key, indices)
  return indices
}

export const circuitQueryPart = {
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
    const sm = this.sampleAt(s, _frame)
    out
      .copy(sm.position)
      .addScaledVector(sm.right, lateral)
      .addScaledVector(sm.up, lift)
    out.y += this._crossSlope(sm, lateral)
    return out
  },
  curvatureAt(this: Circuit, s: number): number {
    const n = this.samples.length
    const f = this.wrapS(s) / this.step
    const i = Math.floor(f) % n
    return lerp(
      this.samples[i].curvature,
      this.samples[(i + 1) % n].curvature,
      f - Math.floor(f),
    )
  },
  racingLineOffset(this: Circuit, s: number): number {
    const n = this.samples.length
    const f = this.wrapS(s) / this.step
    const i = Math.floor(f) % n
    return lerp(
      this.samples[i].racing,
      this.samples[(i + 1) % n].racing,
      f - Math.floor(f),
    )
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
      const indices = nearbySamples(this, cx, cz)
      let bestD = Infinity
      for (const i of indices) {
        const dd = sampleDist2(this.samples, i, p)
        if (dd < bestD) {
          bestD = dd
          bestI = i
        }
      }
      if (!indices.length) bestI = closestSampleInTrack(this.samples, p)
    }

    // Interpolate between cross sections in XZ. On the outside of a bend
    // their spacing grows with lateral offset, well beyond the centreline step.
    const sm = this.samples[bestI]
    const along = alongTrack(sm, p)
    const dir = along >= 0 ? 1 : -1
    const n = this.samples.length
    const next = this.samples[(bestI + dir + n) % n]
    const span = along - alongTrack(next, p)
    const fraction = span * dir > 1e-6 ? Math.min(1, along / span) : 0
    const s = this.wrapS(sm.s + dir * fraction * this.step)
    const frame = this.sampleAt(s, _frame)
    const lateral = _v.subVectors(p, frame.position).dot(frame.right)
    const surfaceY =
      frame.position.y +
      frame.right.y * lateral +
      this._crossSlope(frame, lateral)
    return {
      s,
      lateral,
      height: p.y - surfaceY,
      surfaceY,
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
    const sm = this.sampleAt(s, _frame)
    const position = new THREE.Vector3()
      .copy(sm.position)
      .addScaledVector(sm.right, lateral)
    position.y += this._crossSlope(sm, lateral)
    return {
      s,
      lateral,
      position,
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
const _frame = emptySample()
const _q = new THREE.Vector3()
