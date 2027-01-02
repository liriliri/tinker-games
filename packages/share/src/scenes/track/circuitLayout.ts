import { Vector3 } from 'three'
import { clamp, smoothLoop } from '../../lib/math'
import { TrackLayout } from './trackLayout'
import type { CornerInfo, Sample, TrackDefinition } from './types'

export interface DrsZone {
  detectS: number
  startS: number
  endS: number
  length: number
}

type Coordinates = Pick<Vector3, 'x' | 'y' | 'z'>

type PreparedSample = Omit<Sample, 'position' | 'tangent' | 'right' | 'up'> & {
  position: Coordinates
  tangent: Coordinates
  right: Coordinates
  up: Coordinates
}

/** Structured-cloneable data produced before creating any scene objects. */
export interface PreparedCircuitLayout {
  trackId: string
  halfWidth: number
  length: number
  step: number
  samples: readonly PreparedSample[]
  corners: readonly CornerInfo[]
  sectorStarts: readonly number[]
  drsZones: readonly DrsZone[]
  brakeProfile: Float32Array
}

export class CircuitLayout extends TrackLayout {
  readonly siteDepression = 6
  drsZones: DrsZone[] = []
  brakeProfile?: Float32Array

  override prepareLayout(): void {
    if (this.samples.length) return
    super.prepareLayout()
    for (const sample of this.samples) sample.position.y -= this.siteDepression
    this._findDrsZones()
  }

  protected restoreLayout(layout: PreparedCircuitLayout): void {
    if (layout.trackId !== this.track.id || layout.halfWidth !== this.halfWidth)
      throw new Error('Prepared circuit layout does not match the circuit')
    this.length = layout.length
    this.step = layout.step
    this.corners = layout.corners.map((corner) => ({ ...corner }))
    this.sectorStarts = [...layout.sectorStarts]
    this.drsZones = layout.drsZones.map((zone) => ({ ...zone }))
    this.brakeProfile = layout.brakeProfile.slice()
    // Structured clone preserves the coordinates but drops Vector3 methods.
    this.samples = layout.samples.map((sample) => ({
      ...sample,
      position: new Vector3().copy(sample.position),
      tangent: new Vector3().copy(sample.tangent),
      right: new Vector3().copy(sample.right),
      up: new Vector3().copy(sample.up),
    }))
    this._buildSpatialIndex()
  }

  prepareRacing(): Float32Array {
    this.prepareLayout()
    if (!this.brakeProfile) {
      this._computeRacingLine()
      this.brakeProfile = this._computeSpeedProfile()
    }
    return this.brakeProfile
  }

  /**
   * Minimum-curvature racing line under the track-width constraint: for
   * `centre(s) + right(s) * o(s)`, curvature is `k(s) + o''(s)` to second order,
   * so relaxing `o` toward `-k * step^2 / 2` straightens the path.
   */

  private _computeRacingLine(): void {
    const n = this.samples.length
    const h2 = (this.step * this.step) / 2
    const limit = new Float32Array(n)
    for (let i = 0; i < n; i++)
      limit[i] = Math.max(1.0, this.samples[i].width - 1.15)

    let off: Float32Array = new Float32Array(n)
    const curvature = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const k = this.samples[i].curvature
      curvature[i] = k
      off[i] = clamp(k * 900, -limit[i], limit[i])
    }
    let next: Float32Array = new Float32Array(n)
    const last = n - 1
    for (let pass = 0; pass < 2600; pass++) {
      if (n > 0) {
        const target0 =
          (off[last] + off[n > 1 ? 1 : 0]) * 0.5 + h2 * curvature[0]
        next[0] = clamp(off[0] + 0.42 * (target0 - off[0]), -limit[0], limit[0])
      }
      for (let i = 1; i < last; i++) {
        const target = (off[i - 1] + off[i + 1]) * 0.5 + h2 * curvature[i]
        next[i] = clamp(off[i] + 0.42 * (target - off[i]), -limit[i], limit[i])
      }
      if (last > 0) {
        const targetLast = (off[last - 1] + off[0]) * 0.5 + h2 * curvature[last]
        next[last] = clamp(
          off[last] + 0.42 * (targetLast - off[last]),
          -limit[last],
          limit[last],
        )
      }
      const swap = off
      off = next
      next = swap
    }
    // Bias the line marginally late: a driver sacrifices entry for exit.
    const shift = Math.round(6 / this.step)
    const biased = new Float32Array(n)
    for (let i = 0; i < n; i++)
      biased[i] = off[(i - shift + n) % n] * 0.35 + off[i] * 0.65
    off = smoothLoop(biased, 2, 1)

    for (let i = 0; i < n; i++)
      this.samples[i].racing = clamp(off[i], -limit[i], limit[i])
  }
  /** Quasi-static speed profile along the racing line; its braking trace drives rubber build-up. */

  private _computeSpeedProfile(): Float32Array {
    const n = this.samples.length
    const A_LAT = 29,
      A_BRAKE = 44,
      A_ACCEL = 11.5,
      V_MAX = 87
    const step = this.step

    // Curvature of the racing line, not of the centreline.
    const kLine = new Float32Array(n)
    const rx = new Float32Array(n)
    const rz = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const sm = this.samples[i]
      rx[i] = sm.position.x + sm.right.x * sm.racing
      rz[i] = sm.position.z + sm.right.z * sm.racing
    }
    for (let i = 0; i < n; i++) {
      const ia = (i - 3 + n) % n
      const ic = (i + 3) % n
      const d1x = rx[i] - rx[ia],
        d1z = rz[i] - rz[ia],
        d2x = rx[ic] - rx[i],
        d2z = rz[ic] - rz[i]
      const cross = d1x * d2z - d1z * d2x
      const l1 = Math.hypot(d1x, d1z),
        l2 = Math.hypot(d2x, d2z)
      kLine[i] = Math.abs(cross) / Math.max(1e-4, l1 * l2 * ((l1 + l2) * 0.5))
    }
    const kS = smoothLoop(kLine, Math.round(8 / step), 2)

    const v = new Float32Array(n)
    for (let i = 0; i < n; i++)
      v[i] = Math.min(V_MAX, Math.sqrt(A_LAT / Math.max(1e-5, kS[i])))
    for (let pass = 0; pass < 3; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const j = (i + 1) % n
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * A_BRAKE * step))
      }
      for (let i = 0; i < n; i++) {
        const j = (i - 1 + n) % n
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * A_ACCEL * step))
      }
    }
    const brake = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const decel = (v[i] * v[i] - v[j] * v[j]) / (2 * step)
      brake[i] = clamp(decel / A_BRAKE, 0, 1)
    }
    return smoothLoop(brake, Math.round(6 / step), 2)
  }
  private _findDrsZones(): void {
    const n = this.samples.length
    const straight = (i: number): boolean =>
      Math.abs(this.samples[i % n].curvature) < 0.0026
    const runs: Array<{ a: number; len: number }> = []
    let start = -1
    for (let i = 0; i < n * 2; i++) {
      if (straight(i)) {
        if (start < 0) start = i
      } else if (start >= 0) {
        if (i - start > 4)
          runs.push({ a: start % n, len: (i - start) * this.step })
        start = -1
        if (i >= n) break
      }
    }
    const seen = new Set()
    const unique = runs.filter((r) =>
      seen.has(r.a) ? false : (seen.add(r.a), true),
    )
    unique.sort((a, b) => b.len - a.len)
    const circDist = (a: number, bb: number): number => {
      const d = Math.abs(this.wrapS(a - bb))
      return Math.min(d, this.length - d)
    }
    for (const r of unique) {
      if (r.len < 260) continue
      const sStart = this.wrapS(r.a * this.step + 70)
      const sEnd = this.wrapS(r.a * this.step + r.len - 55)
      if (
        this.drsZones.some(
          (z) =>
            circDist(z.startS, sStart) < 420 || circDist(z.endS, sEnd) < 420,
        )
      )
        continue
      this.drsZones.push({
        detectS: this.wrapS(sStart - 150),
        startS: sStart,
        endS: sEnd,
        length: r.len,
      })
      if (this.drsZones.length >= 3) break
    }
    this.drsZones.sort((a, b) => a.startS - b.startS)
  }
}

export function prepareCircuitLayout(
  track: TrackDefinition,
  width?: number,
): PreparedCircuitLayout {
  const layout = new CircuitLayout(track, width)
  const brakeProfile = layout.prepareRacing()
  return {
    trackId: track.id,
    halfWidth: layout.halfWidth,
    length: layout.length,
    step: layout.step,
    samples: layout.samples,
    corners: layout.corners,
    sectorStarts: layout.sectorStarts,
    drsZones: layout.drsZones,
    brakeProfile,
  }
}
