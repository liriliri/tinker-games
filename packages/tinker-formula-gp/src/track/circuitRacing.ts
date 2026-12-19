/**
 * The racing line, the speed profile and the DRS zones derived from the path.
 */
import { clamp } from 'tinker-share/lib/math'
import { smoothLoop } from './circuitLayout'
import type { Circuit } from './circuit'
export const circuitRacingPart = {
  /**
   * Minimum-curvature racing line under the track-width constraint.
   *
   * Writing the line as `centre(s) + right(s) * o(s)`, the world-space
   * curvature of the line is (to second order) `k(s) + o''(s)`. Relaxing
   * `o` toward `-k * step^2 / 2` while clamping to the usable width therefore
   * straightens the path — which is exactly the out-in-out a driver takes.
   */

  _computeRacingLine(this: Circuit): void {
    const n = this.samples.length
    const h2 = (this.step * this.step) / 2
    const limit = new Float32Array(n)
    for (let i = 0; i < n; i++)
      limit[i] = Math.max(1.0, this.samples[i].width - 1.15)

    let off: Float32Array = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const k = this.samples[i].curvature
      off[i] = clamp(Math.sign(k) * Math.abs(k) * 900, -limit[i], limit[i])
    }
    const next = new Float32Array(n)
    for (let pass = 0; pass < 2600; pass++) {
      for (let i = 0; i < n; i++) {
        const a = off[(i - 1 + n) % n],
          b = off[(i + 1) % n]
        const target = (a + b) * 0.5 + h2 * this.samples[i].curvature
        next[i] = clamp(off[i] + 0.42 * (target - off[i]), -limit[i], limit[i])
      }
      off.set(next)
    }
    // A driver sacrifices a little entry for exit: bias the line marginally
    // late by shifting it against the direction of travel.
    const shift = Math.round(6 / this.step)
    const biased = new Float32Array(n)
    for (let i = 0; i < n; i++)
      biased[i] = off[(i - shift + n) % n] * 0.35 + off[i] * 0.65
    off = smoothLoop(biased, 2, 1)

    for (let i = 0; i < n; i++)
      this.samples[i].racing = clamp(off[i], -limit[i], limit[i])
  },
  /**
   * Quasi-static speed profile along the racing line, used to place rubber
   * build-up in the braking zones and exported for the AI and the HUD.
   */

  _computeSpeedProfile(this: Circuit): void {
    const n = this.samples.length
    const A_LAT = 29,
      A_BRAKE = 44,
      A_ACCEL = 11.5,
      V_MAX = 87
    const step = this.step

    // Curvature of the racing line, not of the centreline.
    const kLine = new Float32Array(n)
    const p = (i: number): { x: number; z: number } => {
      const sm = this.samples[((i % n) + n) % n]
      return {
        x: sm.position.x + sm.right.x * sm.racing,
        z: sm.position.z + sm.right.z * sm.racing,
      }
    }
    for (let i = 0; i < n; i++) {
      const a = p(i - 3),
        b = p(i),
        c = p(i + 3)
      const d1x = b.x - a.x,
        d1z = b.z - a.z,
        d2x = c.x - b.x,
        d2z = c.z - b.z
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
    this.speedProfile = v

    const brake = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const decel = (v[i] * v[i] - v[j] * v[j]) / (2 * step)
      brake[i] = clamp(decel / A_BRAKE, 0, 1)
    }
    this.brakeProfile = smoothLoop(brake, Math.round(6 / step), 2)
  },
  _findDrsZones(this: Circuit): void {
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
  },
}
