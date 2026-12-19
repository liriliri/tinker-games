/**
 * Circuit path geometry: the resampled centreline, corners, elevation, banking and the spatial index.
 */
import * as THREE from 'three'
import { clamp, lerp } from 'tinker-share/lib/math'
import {
  CROWN,
  LAYOUT,
  SAMPLE_STEP,
  START_BEFORE,
  START_CORNER,
  TRACK_WIDTH,
  UP,
  filletPolygon,
  smoothLoop,
} from './circuitLayout'
import type { FilletCorner, Sample } from './circuitTypes'
import type { Circuit } from './circuit'
export const circuitPathPart = {
  _buildPath(this: Circuit): void {
    const { pts, owner, corners, cum, perimeter } = filletPolygon(LAYOUT)

    // Dense polyline -> closed centripetal spline: rounds the arc/straight
    // junctions into something like a transition spiral.
    const ctrl = pts.map((p) => new THREE.Vector3(p.x, 0, p.y))
    const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal', 0.5)
    this.curve = curve

    // Uniform arc-length resampling.
    const probe = 12000
    const raw = []
    let total = 0
    let prev = curve.getPoint(0)
    raw.push({ s: 0, p: prev.clone() })
    for (let i = 1; i <= probe; i++) {
      const p = curve.getPoint(i / probe)
      total += p.distanceTo(prev)
      raw.push({ s: total, p: p.clone() })
      prev = p
    }
    this.length = total

    const count = Math.floor(total / SAMPLE_STEP)
    this.step = total / count
    const samples = new Array<Sample>(count)
    let ri = 0
    for (let i = 0; i < count; i++) {
      const s = i * this.step
      while (ri < raw.length - 2 && raw[ri + 1].s < s) ri++
      const a = raw[ri],
        b = raw[ri + 1]
      const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0
      samples[i] = {
        s,
        position: a.p.clone().lerp(b.p, t),
        tangent: new THREE.Vector3(),
        right: new THREE.Vector3(),
        up: new THREE.Vector3(0, 1, 0),
        curvature: 0,
        banking: 0,
        racing: 0,
        width: this.halfWidth,
        corner: -1,
      }
    }

    this._assignCorners(samples, pts, owner, cum, perimeter)
    this._buildElevation(samples, corners)
    this._buildFrames(samples)
    this._buildWidthAndBanking(samples, corners)

    this.samples = samples
    this._rotateStart(corners)
    this._buildCornerTable(corners)
    this._buildSpatialIndex()

    this.sectorLengths = [this.length / 3, this.length / 3, this.length / 3]
    this.sectorStarts = [0, this.length / 3, (2 * this.length) / 3]
  },
  /**
   * Tag every sample with the LAYOUT corner it belongs to. The spline and the
   * source polyline share a parametrisation to within a fraction of a percent,
   * so a proportional guess refined by a short local search is exact enough.
   */

  _assignCorners(
    this: Circuit,
    samples: Sample[],
    pts: THREE.Vector2[],
    owner: number[],
    cum: Float32Array,
    perimeter: number,
  ): void {
    const m = pts.length
    const n = samples.length
    let cursor = 0
    for (let i = 0; i < n; i++) {
      // Walk the polyline in step with arc length, then refine locally.
      const want = (i / n) * perimeter
      while (cursor < m - 1 && cum[cursor + 1] < want) cursor++
      const guess = cursor
      let best = guess,
        bestD = Infinity
      for (let d = -20; d <= 20; d++) {
        const j = (((guess + d) % m) + m) % m
        const dx = pts[j].x - samples[i].position.x
        const dz = pts[j].y - samples[i].position.z
        const dd = dx * dx + dz * dz
        if (dd < bestD) {
          bestD = dd
          best = j
        }
      }
      samples[i].corner = owner[best]
    }
  },
  /**
   * Elevation is a piecewise-linear profile through the corner elevations,
   * blurred over ~60 m of arc length. That keeps the authored gradients but
   * rounds crests and compressions the way earth-moving actually does.
   */

  _buildElevation(
    this: Circuit,
    samples: Sample[],
    corners: FilletCorner[],
  ): void {
    const n = samples.length
    // Arc position of each corner = the midpoint of the samples it owns.
    const keyS: number[] = new Array<number>(LAYOUT.length).fill(0)
    const keyY: number[] = new Array<number>(LAYOUT.length).fill(0)
    for (let c = 0; c < LAYOUT.length; c++) {
      let first = -1,
        last = -1
      for (let i = 0; i < n; i++)
        if (samples[i].corner === c) {
          if (first < 0) first = i
          last = i
        }
      // A corner too short to own a sample falls back to a proportional guess.
      keyS[c] =
        first < 0
          ? (c / LAYOUT.length) * this.length
          : ((first + last) / 2) * this.step
      keyY[c] = LAYOUT[c].y
    }
    void corners

    const raw = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const s = i * this.step
      // Find the bracketing pair of corner keys on the circle.
      let a = LAYOUT.length - 1
      for (let c = 0; c < LAYOUT.length; c++) if (keyS[c] <= s) a = c
      const b = (a + 1) % LAYOUT.length
      let span = keyS[b] - keyS[a]
      if (span <= 0) span += this.length
      let d = s - keyS[a]
      if (d < 0) d += this.length
      raw[i] = lerp(keyY[a], keyY[b], clamp(d / span, 0, 1))
    }

    const blurred = smoothLoop(raw, Math.round(30 / this.step), 3)
    for (let i = 0; i < n; i++) samples[i].position.y = blurred[i]
  },
  _buildFrames(this: Circuit, samples: Sample[]): void {
    const n = samples.length
    for (let i = 0; i < n; i++) {
      const p0 = samples[(i - 1 + n) % n].position
      const p1 = samples[(i + 1) % n].position
      samples[i].tangent.subVectors(p1, p0).normalize()
    }
    const k = new Float32Array(n)
    const tmp = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      samples[i].right.crossVectors(samples[i].tangent, UP).normalize()
      const tPrev = samples[(i - 1 + n) % n].tangent
      const tNext = samples[(i + 1) % n].tangent
      tmp.subVectors(tNext, tPrev).divideScalar(2 * this.step)
      k[i] = tmp.dot(samples[i].right)
    }
    // Finite differences are noisy, and a real corner has a transition in and
    // out of the constant-radius arc — a ~24 m blur delivers both.
    const ks = smoothLoop(k, Math.round(6 / this.step), 2)
    for (let i = 0; i < n; i++) samples[i].curvature = ks[i]
  },
  _buildWidthAndBanking(
    this: Circuit,
    samples: Sample[],
    corners: FilletCorner[],
  ): void {
    const n = samples.length
    const halfRaw = new Float32Array(n)
    const bankRaw = new Float32Array(n)

    for (let i = 0; i < n; i++) {
      const ci = samples[i].corner
      const spec = ci >= 0 ? LAYOUT[ci] : null
      halfRaw[i] = (spec?.width ?? TRACK_WIDTH) / 2

      const k = samples[i].curvature
      // Default: gentle drainage camber that leans with the corner. A corner
      // flagged `bank` overrides it with real banking.
      let banking = -clamp(k * 8, -0.075, 0.075)
      if (spec?.bank) {
        const authored = 2 * Math.tan((spec.bank * Math.PI) / 180)
        const side = corners[ci].side
        banking = -side * authored
      }
      bankRaw[i] = banking
    }

    const halfS = smoothLoop(halfRaw, Math.round(26 / this.step), 3)
    const bankS = smoothLoop(bankRaw, Math.round(34 / this.step), 3)
    for (let i = 0; i < n; i++) {
      samples[i].width = Math.min(halfS[i], this.halfWidth)
      samples[i].banking = bankS[i]
      samples[i].up
        .set(0, 1, 0)
        .addScaledVector(samples[i].right, -bankS[i] * 0.5)
        .normalize()
    }
  },
  /**
   * Rotate the sample array so s = 0 sits START_BEFORE metres in front of
   * START_CORNER. Authored rather than detected, so the grid, the pit lane and
   * the first braking zone all land where the layout intends.
   */

  _rotateStart(this: Circuit, corners: FilletCorner[]): void {
    const s = this.samples
    const n = s.length
    let first = -1
    for (let i = 0; i < n; i++)
      if (s[i].corner === START_CORNER) {
        first = i
        break
      }
    if (first < 0) return
    const offset =
      (((first - Math.round(START_BEFORE / this.step)) % n) + n) % n
    if (offset === 0) return
    const rotated = s.slice(offset).concat(s.slice(0, offset))
    for (let i = 0; i < n; i++) rotated[i].s = i * this.step
    this.samples = rotated
    this.startIndexOffset = offset
    void corners
  },
  /** Named corner table: arc-length extents, apex, radius and turn direction. */

  _buildCornerTable(this: Circuit, corners: FilletCorner[]): void {
    const s = this.samples
    const n = s.length
    this.corners = []
    for (let c = 0; c < LAYOUT.length; c++) {
      // Find the (possibly wrapped) run of samples owned by this corner.
      let start = -1
      for (let i = 0; i < n; i++) {
        const prev = s[(i - 1 + n) % n].corner
        if (s[i].corner === c && prev !== c) {
          start = i
          break
        }
      }
      if (start < 0) continue
      let len = 0
      while (len < n && s[(start + len) % n].corner === c) len++

      let peakK = 0
      for (let d = 0; d < len; d++) {
        const k = Math.abs(s[(start + d) % n].curvature)
        if (k > peakK) peakK = k
      }
      const spec = LAYOUT[c]
      const geom = corners[c]
      this.corners.push({
        index: this.corners.length,
        layoutIndex: c,
        name: spec.name,
        number: this.corners.length + 1,
        sIn: this.wrapS(start * this.step),
        sOut: this.wrapS((start + len) * this.step),
        sApex: this.wrapS((start + len * 0.58) * this.step),
        length: len * this.step,
        radius: geom.radius,
        side: geom.side, // +1 = right-hander
        peakCurvature: peakK,
        bank: spec.bank ?? 0,
        width: spec.width ?? TRACK_WIDTH,
        kerb: spec.kerb ?? 'standard',
        sausage: !!spec.sausage,
        negative: !!spec.negative,
      })
    }
    this.corners.sort((a, b) => a.sIn - b.sIn)
    this.corners.forEach((c, i) => {
      c.index = i
      c.number = i + 1
    })
  },
  _buildSpatialIndex(this: Circuit): void {
    this._cell = 40
    this._grid.clear()
    for (let i = 0; i < this.samples.length; i++) {
      const p = this.samples[i].position
      const key = `${Math.floor(p.x / this._cell)},${Math.floor(p.z / this._cell)}`
      let arr = this._grid.get(key)
      if (!arr) this._grid.set(key, (arr = []))
      arr.push(i)
    }
  },
  /**
   * Height of the racing surface at a lateral offset, relative to the
   * centreline. `environment.js` inlines this same expression — see the file
   * header before changing it.
   */

  _crossSlope(this: Circuit, sample: Sample, lateral: number): number {
    return (
      -Math.abs(lateral / this.halfWidth) * CROWN +
      sample.banking * lateral * 0.5
    )
  },
}
