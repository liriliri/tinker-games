import * as THREE from 'three'
import { clamp, lerp, smoothLoop } from '../../lib/math'
import { boundsOfXZ } from '../../lib/bounds'
import { filletPolygon } from './layout'
import type { CornerInfo, FilletCorner, Sample, TrackDefinition } from './types'

export const UP = new THREE.Vector3(0, 1, 0)
export const TRACK_WIDTH = 15.2
export const VERGE = 1.1
const SAMPLE_STEP = 2

export class TrackLayout {
  readonly track: TrackDefinition
  halfWidth: number
  samples: Sample[] = []
  corners: CornerInfo[] = []
  length = 0
  step!: number
  sectorStarts!: number[]
  _grid = new Map<number, Map<number, number[]>>()
  _nearby = new Map<string, number[]>()
  _cell!: number

  constructor(track: TrackDefinition, width?: number) {
    this.track = track
    this.halfWidth =
      (width ?? track.reference?.roadWidthM?.max ?? TRACK_WIDTH) / 2
  }

  getCoreBounds() {
    const { minX, maxX, minZ, maxZ } = boundsOfXZ(
      this.samples,
      (sample) => sample.position,
    )
    const pad = 300
    return {
      minX: minX - pad,
      maxX: maxX + pad,
      minZ: minZ - pad,
      maxZ: maxZ + pad,
    }
  }

  wrapS(s: number): number {
    return ((s % this.length) + this.length) % this.length
  }
  prepareLayout(): void {
    if (this.samples.length) return
    const { pts, owner, corners, cum, perimeter } = filletPolygon(
      this.track.vertices,
    )

    // Centripetal spline rounds arc/straight junctions into transition spirals.
    const ctrl = pts.map((p) => new THREE.Vector3(p.x, 0, p.y))
    const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal', 0.5)

    const probe = 12000
    const raw = []
    let total = 0
    let prev = curve.getPoint(0)
    raw.push({ s: 0, p: prev })
    for (let i = 1; i <= probe; i++) {
      const p = curve.getPoint(i / probe)
      total += p.distanceTo(prev)
      raw.push({ s: total, p })
      prev = p
    }
    this.length = total

    const referenceLength = this.track.reference?.lengthM
    const count = Math.floor((referenceLength ?? total) / SAMPLE_STEP)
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
    if (referenceLength !== undefined) {
      const scale = referenceLength / total
      this.length = referenceLength
      this.step *= scale
      for (const sample of samples) {
        sample.s *= scale
        sample.position.multiplyScalar(scale)
      }
    }
    this._buildElevation(samples)
    this._buildFrames(samples)
    this._buildWidthAndBanking(samples, corners)

    this.samples = samples
    this._rotateStart()
    this._buildCornerTable(corners)
    this._buildSpatialIndex()

    this.sectorStarts = [0, this.length / 3, (2 * this.length) / 3]
  }
  /**
   * Tag each sample with its authored corner; the spline stays within a fraction
   * of a percent of the source polyline's parametrisation, so a proportional
   * guess refined locally is exact enough.
   */

  _assignCorners(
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
  }
  /**
   * Piecewise-linear elevation through corner heights, blurred over ~60 m so
   * authored gradients survive while crests and compressions round like earthworks.
   */

  _buildElevation(samples: Sample[]): void {
    const n = samples.length
    const layout = this.track.vertices
    // Each corner key sits at the arc midpoint of the samples it owns.
    const firstIdx = new Int32Array(layout.length).fill(-1)
    const lastIdx = new Int32Array(layout.length).fill(-1)
    for (let i = 0; i < n; i++) {
      const c = samples[i].corner
      if (c >= 0 && c < layout.length) {
        if (firstIdx[c] < 0) firstIdx[c] = i
        lastIdx[c] = i
      }
    }
    const keyS: number[] = new Array<number>(layout.length).fill(0)
    const keyY: number[] = new Array<number>(layout.length).fill(0)
    for (let c = 0; c < layout.length; c++) {
      const first = firstIdx[c]
      const last = lastIdx[c]
      // A corner too short to own a sample falls back to a proportional guess.
      keyS[c] =
        first < 0
          ? (c / layout.length) * this.length
          : ((first + last) / 2) * this.step
      keyY[c] = layout[c].y
    }

    const raw = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const s = i * this.step
      let a = layout.length - 1
      for (let c = 0; c < layout.length; c++) if (keyS[c] <= s) a = c
      const b = (a + 1) % layout.length
      let span = keyS[b] - keyS[a]
      if (span <= 0) span += this.length
      let d = s - keyS[a]
      if (d < 0) d += this.length
      raw[i] = lerp(keyY[a], keyY[b], clamp(d / span, 0, 1))
    }

    const blurred = smoothLoop(raw, Math.round(30 / this.step), 3)
    const elevationChange = this.track.reference?.elevationChangeM
    let base = 0
    let scale = 1
    if (elevationChange !== undefined) {
      let min = Infinity
      let max = -Infinity
      for (const height of blurred) {
        min = Math.min(min, height)
        max = Math.max(max, height)
      }
      if (max > min) {
        base = min
        scale = elevationChange / (max - min)
      }
    }
    for (let i = 0; i < n; i++)
      samples[i].position.y = base + (blurred[i] - base) * scale
  }
  _buildFrames(samples: Sample[]): void {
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
    // Finite differences are noisy; a ~24 m blur smooths them and rounds the
    // entry and exit of constant-radius arcs.
    const ks = smoothLoop(k, Math.round(6 / this.step), 2)
    for (let i = 0; i < n; i++) samples[i].curvature = ks[i]
  }
  _buildWidthAndBanking(samples: Sample[], corners: FilletCorner[]): void {
    const n = samples.length
    const halfRaw = new Float32Array(n)
    const bankRaw = new Float32Array(n)

    const layout = this.track.vertices
    const widthRange = this.track.reference?.roadWidthM
    const defaultWidth = widthRange
      ? (widthRange.min + widthRange.max) / 2
      : TRACK_WIDTH
    for (let i = 0; i < n; i++) {
      const ci = samples[i].corner
      const spec = ci >= 0 ? layout[ci] : null
      const width = spec?.width ?? defaultWidth
      halfRaw[i] =
        (widthRange ? clamp(width, widthRange.min, widthRange.max) : width) / 2

      const k = samples[i].curvature
      // Gentle drainage camber leans with the corner unless an authored bank overrides it.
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
  }
  /**
   * Rotate samples so s = 0 sits the authored distance before the start corner;
   * authored rather than detected so the grid, pit lane and first braking zone
   * land where the layout intends.
   */

  _rotateStart(): void {
    const s = this.samples
    const n = s.length
    let first = -1
    for (let i = 0; i < n; i++)
      if (s[i].corner === this.track.startCorner) {
        first = i
        break
      }
    if (first < 0) return
    const offset =
      (((first - Math.round(this.track.startBefore / this.step)) % n) + n) % n
    if (offset === 0) return
    const rotated = s.slice(offset).concat(s.slice(0, offset))
    for (let i = 0; i < n; i++) rotated[i].s = i * this.step
    this.samples = rotated
  }
  /** Named corner table: arc extents, apex, radius and turn direction. */

  _buildCornerTable(corners: FilletCorner[]): void {
    const s = this.samples
    const n = s.length
    const layout = this.track.vertices
    this.corners = []
    const runStart = new Int32Array(layout.length).fill(-1)
    for (let i = 0; i < n; i++) {
      const c = s[i].corner
      const prev = s[(i - 1 + n) % n].corner
      if (c >= 0 && c < layout.length && prev !== c && runStart[c] < 0)
        runStart[c] = i
    }
    for (let c = 0; c < layout.length; c++) {
      const start = runStart[c]
      if (start < 0) continue
      let len = 0
      while (len < n && s[(start + len) % n].corner === c) len++

      let peakK = 0
      for (let d = 0; d < len; d++) {
        const k = Math.abs(s[(start + d) % n].curvature)
        if (k > peakK) peakK = k
      }
      const spec = layout[c]
      const geom = corners[c]
      this.corners.push({
        index: 0,
        layoutIndex: c,
        name: spec.name,
        number: 0,
        sIn: this.wrapS(start * this.step),
        sOut: this.wrapS((start + len) * this.step),
        sApex: this.wrapS((start + len * 0.58) * this.step),
        length: len * this.step,
        radius: geom.radius,
        side: geom.side, // +1 = right-hander
        peakCurvature: peakK,
        bank: spec.bank ?? 0,
        width: s[(start + Math.floor(len * 0.58)) % n].width * 2,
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
  }
  _buildSpatialIndex(): void {
    this._cell = 40
    this._grid.clear()
    this._nearby.clear()
    for (let i = 0; i < this.samples.length; i++) {
      const p = this.samples[i].position
      const x = Math.floor(p.x / this._cell)
      const z = Math.floor(p.z / this._cell)
      let row = this._grid.get(z)
      if (!row) this._grid.set(z, (row = new Map()))
      let arr = row.get(x)
      if (!arr) row.set(x, (arr = []))
      arr.push(i)
    }
  }
  /** Racing-surface height at a lateral offset relative to the centreline. */

  _crossSlope(sample: Sample, lateral: number): number {
    return crossSlope(this.halfWidth, sample.banking, lateral)
  }
}

/**
 * Racing-surface height relative to the centreline:
 * `-|lateral| / halfWidth * 0.1 + banking * lateral * 0.5`.
 * `banking` is negative in a right-hand corner so the outside edge rises, and
 * road, kerbs and terrain all read the surface through this expression.
 */
export function crossSlope(
  halfWidth: number,
  banking: number,
  lateral: number,
): number {
  return -Math.abs(lateral / halfWidth) * 0.1 + banking * lateral * 0.5
}
