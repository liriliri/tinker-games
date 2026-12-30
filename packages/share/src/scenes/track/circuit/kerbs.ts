import type * as THREE from 'three'
import { createKerbBuilder } from 'tinker-share/models/environments/trackside/kerb'
import { clamp } from 'tinker-share/lib/math'
import { VERGE, vergeDroop } from './layout'
import { emptySample } from './sample'
import type { Circuit } from '.'

export const circuitKerbsPart = {
  _buildKerbs(this: Circuit): THREE.Group {
    const scratch = emptySample()
    const builder = createKerbBuilder({
      detail: this.detail,
      edge: this.halfWidth + VERGE,
      seed: this.id + '/track/kerb-units',
      sampleAt: (s) => this.sampleAt(this.wrapS(s), scratch),
      crossSlope: (sample, lat) => this._crossSlope(sample, lat),
      droopAt: (lat) => vergeDroop(this.halfWidth, lat),
    })
    const span = (a: number, b: number) =>
      (this.wrapS(b) - this.wrapS(a) + this.length) % this.length
    const kerbRun = (
      a: number,
      b: number,
      side: number,
      w: number,
      h: number,
    ) => builder.kerbRun(a, span(a, b), side, w, h)
    const astroRun = (
      a: number,
      b: number,
      side: number,
      w: number,
      taper: number,
    ) => builder.astroRun(a, span(a, b), side, w, taper, taper > 0 ? b : a)
    for (const corner of this.corners) {
      if (corner.kerb === 'none') continue
      const inside = corner.side // +1 right-hander
      const slow = corner.radius < 90
      const chicane = corner.radius < 55 // hairpins and chicanes
      // Fast curves are taken flat and nobody runs the inside, so a white line is the whole story.
      if (corner.radius >= 300 && !corner.negative) continue
      // From 190 m radius: apex kerb only, no exit kerb, or long fillets join
      // onto the next corner into a 300 m candy stripe down both sides.
      const fast = corner.radius >= 190
      const kw = slow ? 1.18 : 0.98
      const kh = slow ? 0.05 : 0.043

      // Apex kerb: a window centred on the apex (~34 m before, ~40 m after),
      // like real 40-60 m apex kerbs regardless of corner length.
      const toIn = Math.min(this.wrapS(corner.sApex - corner.sIn), 200)
      const toOut = Math.min(this.wrapS(corner.sOut - corner.sApex), 200)
      const inA = this.wrapS(corner.sApex - Math.min(toIn + 4, 34))
      const inB = this.wrapS(corner.sApex + Math.min(toOut + 8, 40))
      if (corner.negative) {
        // Gutter through the corner with a short raised kerb run either side; do
        // not derive these from the apex window, which opens after turn-in on
        // long fillets and reverses the pair.
        const gA = this.wrapS(corner.sIn - 10),
          gB = this.wrapS(corner.sOut + 16)
        const first = Math.round(this.wrapS(gA) / this.step)
        const rows = Math.min(
          Math.round(span(gA, gB) / this.step),
          this.samples.length - 2,
        )
        if (rows >= 5)
          builder.negativeRun(
            first,
            rows,
            this.step,
            inside,
            (r) => this.samples[(first + r) % this.samples.length],
          )
        kerbRun(this.wrapS(gA - 24), gA, inside, kw, kh)
        kerbRun(gB, this.wrapS(gB + 24), inside, kw, kh)
      } else {
        kerbRun(inA, inB, inside, kw, kh)
        astroRun(this.wrapS(inA - 4.5), inA, inside, kw, +1)
        astroRun(inB, this.wrapS(inB + 4.5), inside, kw, -1)
      }

      // Exit kerb on the outside, where the car is unloaded; fast corners get a
      // token 22 m, others clamp(len * 0.22 + 14, 14, 42).
      {
        const exitLen = fast ? 22 : clamp(corner.length * 0.22 + 14, 14, 42)
        const exA = this.wrapS(corner.sApex + 6)
        const exB = this.wrapS(corner.sApex + 6 + exitLen)
        const exitKw = kw * 0.92
        kerbRun(exA, exB, -inside, exitKw, kh * 0.85)
        astroRun(exB, this.wrapS(exB + 4.5), -inside, exitKw, -1)
      }

      // Entry kerb on the outside of a chicane or hairpin (radius < 55 m), the
      // only place a driver clips the outside kerb turning in.
      if (chicane) {
        kerbRun(
          this.wrapS(corner.sIn - 20),
          this.wrapS(corner.sIn + 4),
          -inside,
          0.92,
          0.043,
        )
      }

      if (corner.sausage) {
        // A single low, tapered block sits beyond the painted exit kerb.
        const base = kw * 0.92 + 0.25
        builder.humpRun(this.wrapS(corner.sApex + 12), 8, -inside, base, 0.09)
      }
    }

    return builder.build()
  },
}
